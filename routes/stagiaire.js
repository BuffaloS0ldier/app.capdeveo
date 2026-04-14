const express = require('express');
const router = express.Router();
const db = require('../config/db');
const pool = require('../config/postgres');
const { isAuthenticated, isStagiaire } = require('../middleware/auth');
const { logUserAction } = require('../middleware/logger');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

router.use(isAuthenticated, isStagiaire);

/**
 * GET /stagiaire/onboarding
 */
router.get('/onboarding', (req, res) => {
    if (req.session.user.onboarding_complete) {
        return res.redirect('/stagiaire/dashboard');
    }
    res.render('stagiaire/onboarding', { user: req.session.user });
});

/**
 * POST /stagiaire/onboarding/complete
 */
router.post('/onboarding/complete', async (req, res) => {
    try {
        await pool.query('UPDATE users SET onboarding_complete = true WHERE id = $1', [req.session.user.id]);
        req.session.user.onboarding_complete = true;
        res.redirect('/stagiaire/dashboard');
    } catch (error) {
        console.error('Erreur onboarding complete:', error);
        res.redirect('/stagiaire/dashboard');
    }
});

// Guard: rediriger vers onboarding si pas complete
router.use((req, res, next) => {
    if (!req.session.user.onboarding_complete && req.path !== '/onboarding' && !req.path.startsWith('/onboarding/')) {
        return res.redirect('/stagiaire/onboarding');
    }
    next();
});

/**
 * Génère N jours ouvrés (lun-ven) consécutifs à partir d'une date de début
 */
function generateWeekdays(startDate, count) {
    const days = [];
    const d = new Date(startDate + 'T00:00:00');
    let added = 0;
    while (added < count) {
        const dow = d.getDay();
        if (dow >= 1 && dow <= 5) {
            const yyyy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            days.push({ date: `${yyyy}-${mm}-${dd}` });
            added++;
        }
        d.setDate(d.getDate() + 1);
    }
    return days;
}

/**
 * GET /stagiaire/dashboard
 */
router.get('/dashboard', async (req, res) => {
    try {
        console.log('📊 Dashboard stagiaire - ID:', req.session.user.id);

        const todayStr = new Date().toISOString().split('T')[0];

        // Requête SQL avec JOIN au lieu de la syntaxe Supabase
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(u.*) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.stagiaire_id = $1
            AND i.statut = $2
            ORDER BY i.created_at DESC
        `;

        const result = await pool.query(query, [req.session.user.id, 'en_cours']);
        const inscriptions = result.rows || [];

        // Charger aussi les inscriptions terminées pour la satisfaction
        const termineeResult = await pool.query(query, [req.session.user.id, 'terminee']);
        const inscriptionsTerminees = termineeResult.rows || [];

        // Charger les jours de formation pour chaque inscription
        for (let inscription of inscriptions) {
            if (inscription.use_multiple_dates) {
                const datesQuery = `
                    SELECT date_formation, heure_debut, heure_fin, duree_heures, statut
                    FROM formation_dates
                    WHERE inscription_id = $1
                    ORDER BY date_formation ASC
                `;
                const datesResult = await pool.query(datesQuery, [inscription.id]);
                inscription.training_days = (datesResult.rows || []).map(r => ({
                    date: typeof r.date_formation === 'string'
                        ? r.date_formation.split('T')[0]
                        : new Date(r.date_formation).toISOString().split('T')[0]
                }));
            } else if (inscription.date_debut && inscription.nombre_jours) {
                const startStr = typeof inscription.date_debut === 'string'
                    ? inscription.date_debut.split('T')[0]
                    : new Date(inscription.date_debut).toISOString().split('T')[0];
                inscription.training_days = generateWeekdays(startStr, inscription.nombre_jours);
            } else {
                inscription.training_days = [];
            }
        }

        // Récupérer TOUTES les signatures (pas juste aujourd'hui)
        const sigQuery = `
            SELECT * FROM signatures_presence
            WHERE user_id = $1 AND type_signature = 'journee'
        `;
        const sigResult = await pool.query(sigQuery, [req.session.user.id]);
        // signaturesMap[inscription_id][date_YYYY-MM-DD] = signature
        const signaturesMap = {};
        (sigResult.rows || []).forEach(sig => {
            const insId = sig.inscription_id;
            if (!signaturesMap[insId]) signaturesMap[insId] = {};
            const dateKey = typeof sig.date_presence === 'string'
                ? sig.date_presence.split('T')[0]
                : new Date(sig.date_presence).toISOString().split('T')[0];
            signaturesMap[insId][dateKey] = sig;
        });

        // Calculer le taux de présence par inscription
        for (let inscription of inscriptions) {
            const days = inscription.training_days || [];
            const pastOrToday = days.filter(d => d.date <= todayStr);
            const total = pastOrToday.length;
            const insIdSigs = signaturesMap[inscription.id] || {};
            const signed = pastOrToday.filter(d => insIdSigs[d.date]).length;
            inscription.presence_rate = {
                total,
                signed,
                rate: total > 0 ? Math.round((signed / total) * 100) : 0
            };
        }

        // Construire qualiopiMap pour toutes les inscriptions (en_cours + terminee)
        const allInscriptionIds = [
            ...inscriptions.map(i => i.id),
            ...inscriptionsTerminees.map(i => i.id)
        ];

        const qualiopiMap = {};

        if (allInscriptionIds.length > 0) {
            // Auto-positionnements (avec statut)
            const apResult = await pool.query(
                'SELECT inscription_id, statut FROM auto_positionnement_stagiaires WHERE inscription_id = ANY($1)',
                [allInscriptionIds]
            );
            const apMap = {};
            apResult.rows.forEach(r => { apMap[r.inscription_id] = r.statut; });

            // Satisfaction stagiaires
            const satResult = await pool.query(
                'SELECT inscription_id FROM satisfaction_stagiaires WHERE inscription_id = ANY($1)',
                [allInscriptionIds]
            );
            const satSet = new Set(satResult.rows.map(r => r.inscription_id));

            allInscriptionIds.forEach(id => {
                qualiopiMap[id] = {
                    autoPositionnement: !!apMap[id],
                    autoPositionnementStatut: apMap[id] || null,
                    satisfaction: satSet.has(id)
                };
            });
        }

        res.render('stagiaire/dashboard', {
            inscriptions,
            inscriptionsTerminees,
            signaturesMap,
            qualiopiMap,
            todayStr
        });
    } catch (error) {
        console.error('❌ Erreur dashboard stagiaire:', error);
        res.render('stagiaire/dashboard', {
            inscriptions: [],
            inscriptionsTerminees: [],
            signaturesMap: {},
            qualiopiMap: {},
            todayStr: new Date().toISOString().split('T')[0]
        });
    }
});

/**
 * GET /stagiaire/calendrier
 */
router.get('/calendrier', async (req, res) => {
    try {
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(u.*) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.stagiaire_id = $1
            ORDER BY i.date_debut ASC NULLS LAST
        `;

        const result = await pool.query(query, [req.session.user.id]);

        // Pour chaque inscription, récupérer les dates multiples si applicable
        const inscriptions = result.rows || [];
        for (let inscription of inscriptions) {
            if (inscription.use_multiple_dates) {
                const datesQuery = `
                    SELECT date_formation, heure_debut, heure_fin, duree_heures, statut, notes
                    FROM formation_dates
                    WHERE inscription_id = $1
                    ORDER BY date_formation ASC
                `;
                const datesResult = await pool.query(datesQuery, [inscription.id]);
                inscription.dates_formation = datesResult.rows;
            }
        }

        res.render('stagiaire/calendrier', {
            inscriptions: inscriptions
        });
    } catch (error) {
        console.error('Erreur calendrier stagiaire:', error);
        res.render('stagiaire/calendrier', {
            inscriptions: []
        });
    }
});

/**
 * GET /stagiaire/formations
 */
router.get('/formations', async (req, res) => {
    try {
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(u.*) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.stagiaire_id = $1
            ORDER BY i.created_at DESC
        `;

        const result = await pool.query(query, [req.session.user.id]);

        res.render('stagiaire/formations', {
            inscriptions: result.rows || []
        });
    } catch (error) {
        console.error('Erreur formations stagiaire:', error);
        res.render('stagiaire/formations', {
            inscriptions: []
        });
    }
});

/**
 * GET /stagiaire/support
 */
router.get('/support', async (req, res) => {
    try {
        // Récupérer les IDs de formation du stagiaire
        const inscriptionsResult = await pool.query(
            'SELECT formation_id FROM inscriptions WHERE stagiaire_id = $1',
            [req.session.user.id]
        );

        const formationIds = inscriptionsResult.rows.map(i => i.formation_id);

        if (formationIds.length === 0) {
            const fmResult0 = await pool.query(`
                SELECT fm.*, u.nom as uploader_nom, u.prenom as uploader_prenom, u.role as uploader_role_name
                FROM filemanager_files fm
                JOIN users u ON u.id = fm.uploader_id
                WHERE fm.stagiaire_id = $1
                ORDER BY fm.created_at DESC
            `, [req.session.user.id]);
            return res.render('stagiaire/support', {
                supports: [],
                fmFiles: fmResult0.rows
            });
        }

        // Récupérer les ressources pédagogiques visibles pour ces formations
        const ressourcesQuery = `
            SELECT
                r.*,
                f.nom as formation_nom,
                u.prenom as formateur_prenom,
                u.nom as formateur_nom,
                u.role as formateur_role
            FROM ressources_pedagogiques r
            INNER JOIN formations f ON r.formation_id = f.id
            INNER JOIN users u ON r.formateur_id = u.id
            WHERE r.formation_id = ANY($1)
            AND r.visible_stagiaires = true
            ORDER BY r.created_at DESC
        `;

        const ressourcesResult = await pool.query(ressourcesQuery, [formationIds]);

        const fmResult = await pool.query(`
            SELECT fm.*, u.nom as uploader_nom, u.prenom as uploader_prenom, u.role as uploader_role_name
            FROM filemanager_files fm
            JOIN users u ON u.id = fm.uploader_id
            WHERE fm.stagiaire_id = $1
            ORDER BY fm.created_at DESC
        `, [req.session.user.id]);
        const fmFiles = fmResult.rows;

        res.render('stagiaire/support', {
            supports: ressourcesResult.rows || [],
            fmFiles
        });
    } catch (error) {
        console.error('Erreur supports stagiaire:', error);
        res.render('stagiaire/support', {
            supports: [],
            fmFiles: []
        });
    }
});

/**
 * GET /stagiaire/diplomes
 */
router.get('/diplomes', async (req, res) => {
    try {
        const query = `
            SELECT
                d.*,
                row_to_json(f.*) as formation,
                row_to_json(i.*) as inscription
            FROM diplomes d
            INNER JOIN formations f ON d.formation_id = f.id
            INNER JOIN inscriptions i ON d.inscription_id = i.id
            WHERE d.stagiaire_id = $1
            ORDER BY d.date_delivrance DESC
        `;

        const result = await pool.query(query, [req.session.user.id]);

        res.render('stagiaire/diplomes', {
            diplomes: result.rows || []
        });
    } catch (error) {
        console.error('Erreur diplomes stagiaire:', error);
        res.render('stagiaire/diplomes', {
            diplomes: []
        });
    }
});
/**
 * GET /stagiaire/aide
 */
router.get('/aide', async (req, res) => {
    try {
        // Récupérer les tickets
        const ticketsResult = await pool.query(
            'SELECT * FROM tickets WHERE stagiaire_id = $1 ORDER BY created_at DESC',
            [req.session.user.id]
        );

        const tickets = ticketsResult.rows;

        // Récupérer les messages pour chaque ticket
        if (tickets && tickets.length > 0) {
            for (let ticket of tickets) {
                const messagesQuery = `
                    SELECT
                        tm.*,
                        json_build_object('nom', u.nom, 'prenom', u.prenom, 'role', u.role) as auteur
                    FROM tickets_messages tm
                    INNER JOIN users u ON tm.auteur_id = u.id
                    WHERE tm.ticket_id = $1
                    ORDER BY tm.created_at ASC
                `;

                const messagesResult = await pool.query(messagesQuery, [ticket.id]);
                ticket.messages = messagesResult.rows || [];
            }
        }

        res.render('stagiaire/aide', {
            tickets: tickets || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur aide stagiaire:', error);
        res.render('stagiaire/aide', {
            tickets: [],
            error: 'Erreur lors du chargement des tickets'
        });
    }
});

/**
 * POST /stagiaire/aide/ticket
 */
router.post('/aide/ticket', async (req, res) => {
    try {
        const { sujet, description, priorite } = req.body;

        // Créer le ticket
        const { data: ticket, error: ticketError } = await db
            .from('tickets')
            .insert([{
                stagiaire_id: req.session.user.id,
                sujet,
                description,
                priorite: priorite || 'normale',
                statut: 'ouvert',
                unread_admin: true,
                unread_stagiaire: false
            }])
            .select()
            .single();

        if (ticketError) throw ticketError;

        // Créer le premier message
        const { error: messageError } = await db
            .from('tickets_messages')
            .insert([{
                ticket_id: ticket.id,
                auteur_id: req.session.user.id,
                message: description
            }]);

        if (messageError) throw messageError;

        res.redirect('/stagiaire/aide?success=Votre demande a été envoyée avec succès');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/stagiaire/aide?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /stagiaire/aide/ticket/:id/message
 */
router.post('/aide/ticket/:id/message', async (req, res) => {
    try {
        const { id } = req.params;
        const { message } = req.body;

        // Vérifier que le ticket appartient au stagiaire
        const { data: ticket } = await db
            .from('tickets')
            .select('*')
            .eq('id', id)
            .eq('stagiaire_id', req.session.user.id)
            .single();

        if (!ticket) {
            return res.redirect('/stagiaire/aide?error=Ticket non trouvé');
        }

        // Ajouter le message
        const { error: messageError } = await db
            .from('tickets_messages')
            .insert([{
                ticket_id: id,
                auteur_id: req.session.user.id,
                message
            }]);

        if (messageError) throw messageError;

        // Marquer comme non lu pour l'admin
        await db
            .from('tickets')
            .update({
                unread_admin: true,
                unread_stagiaire: false,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        res.redirect('/stagiaire/aide?success=Message envoyé');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/stagiaire/aide?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /stagiaire/evaluations
 * Consulter toutes mes évaluations
 */
router.get('/evaluations', async (req, res) => {
    try {
        // Récupérer toutes les inscriptions du stagiaire
        const inscriptionsQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                json_build_object('nom', u.nom, 'prenom', u.prenom) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.stagiaire_id = $1
            ORDER BY i.date_debut DESC
        `;

        const inscriptionsResult = await pool.query(inscriptionsQuery, [req.session.user.id]);
        const inscriptions = inscriptionsResult.rows;

        // Pour chaque inscription, récupérer les stats d'évaluation
        if (inscriptions && inscriptions.length > 0) {
            for (let inscription of inscriptions) {
                // Chercher l'evaluation globale
                const evalResult = await pool.query(
                    'SELECT * FROM evaluations WHERE inscription_id = $1',
                    [inscription.id]
                );
                const evaluation = evalResult.rows[0];

                if (evaluation) {
                    // Charger les objectifs evalues
                    const objResult = await pool.query(
                        'SELECT statut FROM evaluations_objectifs WHERE evaluation_id = $1',
                        [evaluation.id]
                    );
                    const objectifs = objResult.rows;

                    inscription.evaluation = evaluation;
                    inscription.stats = {
                        total: objectifs.length,
                        acquis: objectifs.filter(e => e.statut === 'acquis').length,
                        en_cours: objectifs.filter(e => e.statut === 'en_cours').length,
                        non_acquis: objectifs.filter(e => e.statut === 'non_acquis').length,
                        note_globale: evaluation.note_globale,
                        commentaire_global: evaluation.commentaire
                    };
                    inscription.stats.taux_reussite = inscription.stats.total > 0
                        ? Math.round((inscription.stats.acquis / inscription.stats.total) * 100)
                        : 0;
                } else {
                    inscription.stats = { total: 0, acquis: 0, en_cours: 0, non_acquis: 0, taux_reussite: 0 };
                }
            }
        }

        res.render('stagiaire/evaluations', {
            inscriptions: inscriptions || []
        });
    } catch (error) {
        console.error('Erreur evaluations stagiaire:', error);
        res.render('stagiaire/evaluations', {
            inscriptions: []
        });
    }
});

/**
 * GET /stagiaire/evaluations/:inscriptionId
 * Détail des évaluations pour une formation
 */
router.get('/evaluations/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        // Récupérer l'inscription
        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                json_build_object('nom', u.nom, 'prenom', u.prenom, 'email', u.email) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.id = $1 AND i.stagiaire_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Recuperer l'evaluation globale
        const evalGlobalResult = await pool.query(
            'SELECT * FROM evaluations WHERE inscription_id = $1',
            [inscriptionId]
        );
        const evaluationGlobale = evalGlobalResult.rows[0] || null;

        let evaluations = [];
        if (evaluationGlobale) {
            // Recuperer les objectifs evalues
            const evaluationsQuery = `
                SELECT
                    eo.*,
                    o.titre as objectif_titre,
                    o.description as objectif_description,
                    o.ordre as objectif_ordre
                FROM evaluations_objectifs eo
                INNER JOIN objectifs_pedagogiques o ON eo.objectif_id = o.id
                WHERE eo.evaluation_id = $1
                ORDER BY o.ordre ASC
            `;
            const evaluationsResult = await pool.query(evaluationsQuery, [evaluationGlobale.id]);
            evaluations = evaluationsResult.rows;
        }

        // Calculer les statistiques
        const stats = {
            total: evaluations.length,
            acquis: evaluations.filter(e => e.statut === 'acquis').length,
            en_cours: evaluations.filter(e => e.statut === 'en_cours').length,
            non_acquis: evaluations.filter(e => e.statut === 'non_acquis').length,
            note_globale: evaluationGlobale ? evaluationGlobale.note_globale : null,
            commentaire_global: evaluationGlobale ? evaluationGlobale.commentaire : null
        };

        stats.taux_reussite = stats.total > 0 ? Math.round((stats.acquis / stats.total) * 100) : 0;

        res.render('stagiaire/evaluations-detail', {
            inscription,
            evaluations,
            evaluationGlobale,
            stats
        });
    } catch (error) {
        console.error('Erreur:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * GET /stagiaire/absences
 * Consulter mes absences
 */
router.get('/absences', async (req, res) => {
    try {
        // Récupérer les absences du stagiaire
        const absencesQuery = `
            SELECT
                a.*,
                i.formation_id,
                f.nom as formation_nom,
                u.prenom as formateur_prenom,
                u.nom as formateur_nom
            FROM absences a
            INNER JOIN inscriptions i ON a.inscription_id = i.id
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE a.stagiaire_id = $1
            ORDER BY a.date_absence DESC
        `;

        const absencesResult = await pool.query(absencesQuery, [req.session.user.id]);

        // Calculer les statistiques
        const absences = absencesResult.rows || [];
        const stats = {
            total: absences.length,
            justifiees: absences.filter(a => a.motif === 'justifiee').length,
            non_justifiees: absences.filter(a => a.motif === 'non_justifiee').length,
            retards: absences.filter(a => a.motif === 'retard').length,
            total_heures: absences.reduce((sum, a) => sum + (parseFloat(a.duree_heures) || 0), 0)
        };

        res.render('stagiaire/absences', {
            absences,
            stats,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur absences stagiaire:', error);
        res.render('stagiaire/absences', {
            absences: [],
            stats: { total: 0, justifiees: 0, non_justifiees: 0, retards: 0, total_heures: 0 },
            success: req.query.success,
            error: req.query.error
        });
    }
});

/**
 * GET /stagiaire/connexions
 * Consulter mes connexions visio
 */
router.get('/connexions', async (req, res) => {
    try {
        // Récupérer les connexions du stagiaire
        const connexionsQuery = `
            SELECT
                c.*,
                i.formation_id,
                f.nom as formation_nom,
                f.duree_heures as formation_duree
            FROM connexions_visio c
            INNER JOIN inscriptions i ON c.inscription_id = i.id
            INNER JOIN formations f ON i.formation_id = f.id
            WHERE c.stagiaire_id = $1
            ORDER BY c.date_session DESC, c.heure_connexion DESC
        `;

        const connexionsResult = await pool.query(connexionsQuery, [req.session.user.id]);

        // Calculer les statistiques
        const connexions = connexionsResult.rows || [];
        const stats = {
            total_sessions: connexions.length,
            total_minutes: connexions.reduce((sum, c) => sum + (parseInt(c.duree_minutes) || 0), 0),
            moyenne_duree: connexions.length > 0
                ? Math.round(connexions.reduce((sum, c) => sum + (parseInt(c.duree_minutes) || 0), 0) / connexions.length)
                : 0,
            derniere_connexion: connexions.length > 0 ? connexions[0].heure_connexion : null
        };

        res.render('stagiaire/connexions', {
            connexions,
            stats,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur connexions stagiaire:', error);
        res.render('stagiaire/connexions', {
            connexions: [],
            stats: { total_sessions: 0, total_minutes: 0, moyenne_duree: 0, derniere_connexion: null },
            success: req.query.success,
            error: req.query.error
        });
    }
});

/**
 * GET /stagiaire/presence
 * Feuille d'émargement - Signature de présence
 */
router.get('/presence', async (req, res) => {
    try {
        // Récupérer les inscriptions en cours
        const inscriptionsQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                json_build_object('nom', u.nom, 'prenom', u.prenom) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.stagiaire_id = $1
            AND i.statut = 'en_cours'
            ORDER BY i.created_at DESC
        `;
        const inscriptionsResult = await pool.query(inscriptionsQuery, [req.session.user.id]);
        const inscriptions = inscriptionsResult.rows || [];

        // Récupérer les signatures du jour pour ce stagiaire
        const signaturesQuery = `
            SELECT * FROM signatures_presence
            WHERE user_id = $1 AND date_presence = CURRENT_DATE
        `;
        const signaturesResult = await pool.query(signaturesQuery, [req.session.user.id]);
        const signatures = signaturesResult.rows || [];

        // Mapper les signatures par inscription_id et type
        const signaturesMap = {};
        signatures.forEach(sig => {
            if (!signaturesMap[sig.inscription_id]) signaturesMap[sig.inscription_id] = {};
            signaturesMap[sig.inscription_id][sig.type_signature] = sig;
        });

        res.render('stagiaire/presence', {
            inscriptions,
            signaturesMap,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur presence stagiaire:', error);
        res.render('stagiaire/presence', {
            inscriptions: [],
            signaturesMap: {},
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * POST /stagiaire/presence/signer
 * Enregistrer une signature de présence
 */
router.post('/presence/signer', async (req, res) => {
    try {
        const { inscription_id, type_signature, signature_data } = req.body;

        if (!inscription_id || !type_signature || !signature_data) {
            return res.status(400).json({ success: false, message: 'Données manquantes' });
        }

        // Vérifier que l'inscription appartient au stagiaire
        const inscriptionCheck = await pool.query(
            'SELECT id FROM inscriptions WHERE id = $1 AND stagiaire_id = $2 AND statut = $3',
            [inscription_id, req.session.user.id, 'en_cours']
        );
        if (inscriptionCheck.rows.length === 0) {
            return res.status(403).json({ success: false, message: 'Inscription non trouvée' });
        }

        // Insérer la signature
        const insertQuery = `
            INSERT INTO signatures_presence (inscription_id, user_id, user_role, date_presence, type_signature, signature_data, heure_signature, ip_address, user_agent)
            VALUES ($1, $2, 'stagiaire', CURRENT_DATE, $3, $4, NOW(), $5, $6)
            RETURNING *
        `;
        const result = await pool.query(insertQuery, [
            inscription_id,
            req.session.user.id,
            type_signature,
            signature_data,
            req.ip || req.connection.remoteAddress,
            req.headers['user-agent']
        ]);

        res.json({ success: true, signature: result.rows[0] });
    } catch (error) {
        // Contrainte UNIQUE violée = déjà signé
        if (error.code === '23505') {
            return res.status(409).json({ success: false, message: 'Vous avez déjà signé' });
        }
        console.error('Erreur signature:', error);
        res.status(500).json({ success: false, message: 'Erreur serveur' });
    }
});

/**
 * ========================================
 * QUESTIONNAIRE DE POSITIONNEMENT (Qualiopi)
 * ========================================
 */

/**
 * GET /stagiaire/positionnement/:inscriptionId
 * Vue lecture seule du questionnaire de positionnement
 */
router.get('/positionnement/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(u.*) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.id = $1 AND i.stagiaire_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer le questionnaire
        const questionnaireResult = await pool.query(
            'SELECT * FROM questionnaires_positionnement WHERE inscription_id = $1',
            [inscriptionId]
        );
        const questionnaire = questionnaireResult.rows[0] || null;

        let prerequis = [];
        let competences = [];

        if (questionnaire) {
            const prerequisResult = await pool.query(
                'SELECT * FROM positionnement_prerequis WHERE questionnaire_id = $1 ORDER BY ordre ASC',
                [questionnaire.id]
            );
            prerequis = prerequisResult.rows;

            const competencesResult = await pool.query(
                'SELECT * FROM positionnement_competences WHERE questionnaire_id = $1 ORDER BY ordre ASC',
                [questionnaire.id]
            );
            competences = competencesResult.rows;
        }

        res.render('stagiaire/positionnement', {
            inscription,
            questionnaire,
            prerequis,
            competences
        });
    } catch (error) {
        console.error('Erreur positionnement stagiaire:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * ========================================
 * COMPTE-RENDU D'ENTRETIEN (Qualiopi)
 * ========================================
 */

/**
 * GET /stagiaire/entretien/:inscriptionId
 * Voir le compte-rendu + signer
 */
router.get('/entretien/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                json_build_object('nom', u.nom, 'prenom', u.prenom, 'email', u.email) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.id = $1 AND i.stagiaire_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer l'entretien
        const entretienResult = await pool.query(
            'SELECT * FROM comptes_rendus_entretien WHERE inscription_id = $1',
            [inscriptionId]
        );
        const entretien = entretienResult.rows[0] || null;

        res.render('stagiaire/entretien', {
            inscription,
            entretien
        });
    } catch (error) {
        console.error('Erreur entretien stagiaire:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * ========================================
 * AUTO-POSITIONNEMENT STAGIAIRE (Qualiopi)
 * ========================================
 */

/**
 * GET /stagiaire/auto-positionnement/:inscriptionId
 * Formulaire d'auto-evaluation des competences
 */
router.get('/auto-positionnement/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(u.*) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.id = $1 AND i.stagiaire_id = $2
            AND i.statut IN ('en_cours', 'terminee')
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvee',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas acces.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Charger les objectifs pedagogiques de la formation
        const objectifsResult = await pool.query(
            'SELECT * FROM objectifs_pedagogiques WHERE formation_id = $1 AND is_active = true ORDER BY ordre ASC',
            [inscription.formation_id]
        );
        const objectifs = objectifsResult.rows;

        // Charger les questions prerequis de la formation
        const prerequisResult = await pool.query(
            'SELECT * FROM formations_prerequis WHERE formation_id = $1 ORDER BY ordre ASC',
            [inscription.formation_id]
        );
        const prerequisQuestions = prerequisResult.rows;

        // Charger l'auto-positionnement existant
        const autoPositionnementResult = await pool.query(
            'SELECT * FROM auto_positionnement_stagiaires WHERE inscription_id = $1',
            [inscriptionId]
        );
        const autoPositionnement = autoPositionnementResult.rows[0] || null;

        let competences = [];
        let prerequisReponses = [];
        if (autoPositionnement) {
            const competencesResult = await pool.query(
                'SELECT * FROM auto_positionnement_competences WHERE auto_positionnement_id = $1 ORDER BY ordre ASC',
                [autoPositionnement.id]
            );
            competences = competencesResult.rows;

            const prerequisReponsesResult = await pool.query(
                'SELECT * FROM positionnement_prerequis_reponses WHERE auto_positionnement_id = $1',
                [autoPositionnement.id]
            );
            prerequisReponses = prerequisReponsesResult.rows;
        }

        res.render('stagiaire/auto-positionnement', {
            inscription,
            objectifs,
            autoPositionnement,
            competences,
            prerequisQuestions,
            prerequisReponses
        });
    } catch (error) {
        console.error('Erreur auto-positionnement stagiaire:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * POST /stagiaire/auto-positionnement/:inscriptionId
 * Enregistrer l'auto-positionnement (AJAX)
 */
router.post('/auto-positionnement/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;
        const { competences, amenagement, detail_amenagement, complete, contexte_usage, attentes, prerequis_reponses } = req.body;

        // Verifier que l'inscription appartient au stagiaire
        const inscriptionCheck = await pool.query(
            'SELECT id, formation_id FROM inscriptions WHERE id = $1 AND stagiaire_id = $2 AND statut IN ($3, $4)',
            [inscriptionId, req.session.user.id, 'en_cours', 'terminee']
        );
        if (inscriptionCheck.rows.length === 0) {
            return res.status(403).json({ error: 'Inscription non trouvee' });
        }

        // UPSERT auto_positionnement_stagiaires
        const existingResult = await pool.query(
            'SELECT id FROM auto_positionnement_stagiaires WHERE inscription_id = $1',
            [inscriptionId]
        );

        let autoPositionnementId;
        const statut = complete ? 'complet' : 'brouillon';
        const completedAt = complete ? new Date().toISOString() : null;
        const dateValidation = complete ? new Date().toISOString() : null;
        const contexteArr = Array.isArray(contexte_usage) ? contexte_usage : [];
        const attentesArr = Array.isArray(attentes) ? attentes : [];

        if (existingResult.rows.length > 0) {
            autoPositionnementId = existingResult.rows[0].id;
            await pool.query(
                `UPDATE auto_positionnement_stagiaires
                 SET besoin_amenagement = $1, detail_amenagement = $2, statut = $3, completed_at = $4,
                     contexte_usage = $5, attentes = $6, date_validation = $7
                 WHERE id = $8`,
                [amenagement, detail_amenagement, statut, completedAt, contexteArr, attentesArr, dateValidation, autoPositionnementId]
            );
        } else {
            const insertResult = await pool.query(
                `INSERT INTO auto_positionnement_stagiaires (inscription_id, stagiaire_id, besoin_amenagement, detail_amenagement, statut, completed_at, contexte_usage, attentes, date_validation)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
                [inscriptionId, req.session.user.id, amenagement, detail_amenagement, statut, completedAt, contexteArr, attentesArr, dateValidation]
            );
            autoPositionnementId = insertResult.rows[0].id;
        }

        // DELETE + re-INSERT competences
        await pool.query('DELETE FROM auto_positionnement_competences WHERE auto_positionnement_id = $1', [autoPositionnementId]);

        if (competences && competences.length > 0) {
            for (let i = 0; i < competences.length; i++) {
                const c = competences[i];
                await pool.query(
                    `INSERT INTO auto_positionnement_competences (auto_positionnement_id, objectif_id, competence_titre, niveau, commentaire, ordre)
                     VALUES ($1, $2, $3, $4, $5, $6)`,
                    [autoPositionnementId, c.objectif_id, c.titre, c.niveau, c.commentaire || '', i]
                );
            }
        }

        // DELETE + re-INSERT prerequis reponses
        await pool.query('DELETE FROM positionnement_prerequis_reponses WHERE auto_positionnement_id = $1', [autoPositionnementId]);

        if (prerequis_reponses && prerequis_reponses.length > 0) {
            for (const pr of prerequis_reponses) {
                if (pr.prerequis_id && pr.reponse) {
                    await pool.query(
                        `INSERT INTO positionnement_prerequis_reponses (auto_positionnement_id, prerequis_id, reponse, commentaire)
                         VALUES ($1, $2, $3, $4)`,
                        [autoPositionnementId, pr.prerequis_id, pr.reponse, pr.commentaire || '']
                    );
                }
            }
        }

        // Log de l'action
        try {
            const inscInfo = await pool.query(
                `SELECT f.nom as formation_nom, u.prenom || ' ' || u.nom as stagiaire_nom
                 FROM inscriptions i
                 JOIN formations f ON i.formation_id = f.id
                 JOIN users u ON i.stagiaire_id = u.id
                 WHERE i.id = $1`, [inscriptionId]
            );
            const info = inscInfo.rows[0] || {};
            await db.from('logs').insert({
                user_id: req.session.user.id,
                user_role: req.session.user.role,
                action: complete ? 'Validation test de positionnement' : 'Enregistrement brouillon test de positionnement',
                details: JSON.stringify({
                    inscription_id: inscriptionId,
                    formation: info.formation_nom || '',
                    stagiaire: info.stagiaire_nom || '',
                    statut: complete ? 'complet' : 'brouillon',
                    nb_competences: competences ? competences.length : 0,
                    timestamp: new Date().toISOString()
                }),
                ip_address: req.ip || req.connection.remoteAddress,
                user_agent: req.get('user-agent') || 'Unknown'
            });
        } catch (logErr) {
            console.error('Erreur log positionnement:', logErr);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur save auto-positionnement:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /stagiaire/auto-positionnement/:inscriptionId/valider
 * Valider definitivement l'auto-positionnement
 */
router.post('/auto-positionnement/:inscriptionId/valider', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const result = await pool.query(
            `UPDATE auto_positionnement_stagiaires
             SET statut = 'complet', date_validation = NOW(), completed_at = NOW()
             WHERE inscription_id = $1 AND stagiaire_id = $2
             RETURNING id`,
            [inscriptionId, req.session.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Auto-positionnement non trouve' });
        }

        // Log de la validation définitive
        try {
            const inscInfo = await pool.query(
                `SELECT f.nom as formation_nom FROM inscriptions i
                 JOIN formations f ON i.formation_id = f.id WHERE i.id = $1`, [inscriptionId]
            );
            await db.from('logs').insert({
                user_id: req.session.user.id,
                user_role: req.session.user.role,
                action: 'Validation définitive test de positionnement',
                details: JSON.stringify({
                    inscription_id: inscriptionId,
                    formation: inscInfo.rows[0]?.formation_nom || '',
                    timestamp: new Date().toISOString()
                }),
                ip_address: req.ip || req.connection.remoteAddress,
                user_agent: req.get('user-agent') || 'Unknown'
            });
        } catch (logErr) {
            console.error('Erreur log validation positionnement:', logErr);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur validation auto-positionnement:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * ========================================
 * SATISFACTION STAGIAIRE (Qualiopi)
 * ========================================
 */

/**
 * GET /stagiaire/satisfaction/:inscriptionId
 * Questionnaire de satisfaction (formation terminee uniquement)
 */
router.get('/satisfaction/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(u.*) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.id = $1 AND i.stagiaire_id = $2
            AND i.statut = 'terminee'
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Formation non disponible',
                message: 'Le questionnaire de satisfaction n\'est disponible que pour les formations terminees.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Charger la satisfaction existante
        const satisfactionResult = await pool.query(
            'SELECT * FROM satisfaction_stagiaires WHERE inscription_id = $1',
            [inscriptionId]
        );
        const satisfaction = satisfactionResult.rows[0] || null;

        res.render('stagiaire/satisfaction', {
            inscription,
            satisfaction
        });
    } catch (error) {
        console.error('Erreur satisfaction stagiaire:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * POST /stagiaire/satisfaction/:inscriptionId
 * Enregistrer la satisfaction (AJAX)
 */
router.post('/satisfaction/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;
        const {
            note_contenu_formation, commentaire_contenu_formation,
            note_qualite_formateur, commentaire_qualite_formateur,
            note_support_pedagogique, commentaire_support_pedagogique,
            note_organisation, commentaire_organisation,
            note_recommandation, commentaire_recommandation,
            commentaire_global, suggestions_amelioration
        } = req.body;

        // Verifier que l'inscription appartient au stagiaire et est terminee
        const inscriptionCheck = await pool.query(
            'SELECT id FROM inscriptions WHERE id = $1 AND stagiaire_id = $2 AND statut = $3',
            [inscriptionId, req.session.user.id, 'terminee']
        );
        if (inscriptionCheck.rows.length === 0) {
            return res.status(403).json({ error: 'Inscription non trouvee ou formation non terminee' });
        }

        // UPSERT satisfaction_stagiaires
        const existingResult = await pool.query(
            'SELECT id FROM satisfaction_stagiaires WHERE inscription_id = $1',
            [inscriptionId]
        );

        if (existingResult.rows.length > 0) {
            await pool.query(
                `UPDATE satisfaction_stagiaires SET
                    note_contenu_formation = $1, commentaire_contenu_formation = $2,
                    note_qualite_formateur = $3, commentaire_qualite_formateur = $4,
                    note_support_pedagogique = $5, commentaire_support_pedagogique = $6,
                    note_organisation = $7, commentaire_organisation = $8,
                    note_recommandation = $9, commentaire_recommandation = $10,
                    commentaire_global = $11, suggestions_amelioration = $12
                 WHERE inscription_id = $13`,
                [
                    note_contenu_formation, commentaire_contenu_formation,
                    note_qualite_formateur, commentaire_qualite_formateur,
                    note_support_pedagogique, commentaire_support_pedagogique,
                    note_organisation, commentaire_organisation,
                    note_recommandation, commentaire_recommandation,
                    commentaire_global, suggestions_amelioration,
                    inscriptionId
                ]
            );
        } else {
            await pool.query(
                `INSERT INTO satisfaction_stagiaires
                    (inscription_id, stagiaire_id, note_contenu_formation, commentaire_contenu_formation,
                     note_qualite_formateur, commentaire_qualite_formateur,
                     note_support_pedagogique, commentaire_support_pedagogique,
                     note_organisation, commentaire_organisation,
                     note_recommandation, commentaire_recommandation,
                     commentaire_global, suggestions_amelioration)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
                [
                    inscriptionId, req.session.user.id,
                    note_contenu_formation, commentaire_contenu_formation,
                    note_qualite_formateur, commentaire_qualite_formateur,
                    note_support_pedagogique, commentaire_support_pedagogique,
                    note_organisation, commentaire_organisation,
                    note_recommandation, commentaire_recommandation,
                    commentaire_global, suggestions_amelioration
                ]
            );
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur save satisfaction stagiaire:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /stagiaire/entretien/:id/signer
 * Signature stagiaire sur l'entretien (AJAX)
 */
router.post('/entretien/:id/signer', async (req, res) => {
    try {
        const { id } = req.params;
        const { signature_data } = req.body;

        if (!signature_data) {
            return res.status(400).json({ error: 'Signature manquante' });
        }

        // Vérifier que l'entretien appartient au stagiaire
        const checkQuery = await pool.query(
            'SELECT * FROM comptes_rendus_entretien WHERE id = $1 AND stagiaire_id = $2',
            [id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        await pool.query(
            `UPDATE comptes_rendus_entretien
             SET signature_stagiaire = $1, date_signature_stagiaire = NOW(), updated_at = NOW()
             WHERE id = $2`,
            [signature_data, id]
        );

        // Si le formateur a déjà signé, passer en statut 'signe'
        const entretien = checkQuery.rows[0];
        if (entretien.signature_formateur) {
            await pool.query(
                `UPDATE comptes_rendus_entretien SET statut = 'signe', updated_at = NOW() WHERE id = $1`,
                [id]
            );
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur signature entretien stagiaire:', error);
        res.status(500).json({ error: error.message });
    }
});

// Règlement intérieur
router.get('/reglement-interieur', isAuthenticated, async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM reglement_interieur ORDER BY updated_at DESC LIMIT 1');
        const reglement = result.rows[0] || null;
        res.render('stagiaire/reglement-interieur', { reglement, error: null });
    } catch (err) {
        console.error('Erreur règlement intérieur:', err);
        res.render('stagiaire/reglement-interieur', { reglement: null, error: 'Erreur serveur' });
    }
});

// ============================================================
// FILEMANAGER - Stagiaire
// ============================================================

const UUID_REGEX_FMS = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPLOADS_FM_BASE_S = path.join(__dirname, '../uploads/filemanager');

function validateFmPathS(filePath) {
    return path.resolve(filePath).startsWith(path.resolve(UPLOADS_FM_BASE_S));
}

const fmStorageStagiaire = multer.diskStorage({
    destination: function (req, file, cb) {
        const stagiaireId = req.session.user.id;
        if (!UUID_REGEX_FMS.test(stagiaireId)) return cb(new Error('Invalid ID'));
        const dir = path.join(UPLOADS_FM_BASE_S, stagiaireId);
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: function (req, file, cb) {
        const ts = Date.now();
        const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, ts + '_' + safe);
    }
});
const fmUploadStagiaire = multer({ storage: fmStorageStagiaire, limits: { fileSize: 20 * 1024 * 1024 } });

/**
 * GET /stagiaire/filemanager
 */
router.get('/filemanager', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT fm.*, u.nom AS uploader_nom, u.prenom AS uploader_prenom
            FROM filemanager_files fm
            JOIN users u ON u.id = fm.uploader_id
            WHERE fm.stagiaire_id = $1
            ORDER BY fm.created_at DESC
        `, [req.session.user.id]);
        res.render('stagiaire/filemanager', { files: result.rows });
    } catch (error) {
        console.error('Erreur filemanager stagiaire:', error);
        res.render('stagiaire/filemanager', { files: [], error: error.message });
    }
});

/**
 * POST /stagiaire/filemanager/upload
 */
router.post('/filemanager/upload', fmUploadStagiaire.single('fichier'), async (req, res) => {
    try {
        if (!req.file) return res.redirect('/stagiaire/support&error=Aucun fichier');
        if (!validateFmPathS(req.file.path)) {
            fs.unlinkSync(req.file.path);
            return res.redirect('/stagiaire/support&error=Chemin invalide');
        }
        await pool.query(`
            INSERT INTO filemanager_files (stagiaire_id, uploader_id, uploader_role, filename, original_name, size_bytes, mime_type)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [req.session.user.id, req.session.user.id, 'stagiaire', req.file.filename, req.file.originalname, req.file.size, req.file.mimetype]);
        res.redirect('/stagiaire/support&success=Fichier envoyé');
    } catch (error) {
        console.error('Erreur upload filemanager stagiaire:', error);
        res.redirect('/stagiaire/support&error=' + encodeURIComponent(error.message));
    }
});

/**
 * DELETE /stagiaire/filemanager/file/:fileId
 */
router.delete('/filemanager/file/:fileId', async (req, res) => {
    const { fileId } = req.params;
    if (!UUID_REGEX_FMS.test(fileId)) return res.status(400).json({ error: 'ID invalide' });
    try {
        const result = await pool.query('SELECT * FROM filemanager_files WHERE id = $1', [fileId]);
        if (!result.rows[0]) return res.status(404).json({ error: 'Fichier introuvable' });
        const file = result.rows[0];
        // Seul le stagiaire lui-même peut supprimer ses propres fichiers
        if (file.stagiaire_id !== req.session.user.id || file.uploader_id !== req.session.user.id) {
            return res.status(403).json({ error: 'Accès refusé' });
        }
        const filePath = path.join(UPLOADS_FM_BASE_S, file.stagiaire_id, file.filename);
        if (!validateFmPathS(filePath)) return res.status(400).json({ error: 'Chemin invalide' });
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        await pool.query('DELETE FROM filemanager_files WHERE id = $1', [fileId]);
        res.json({ success: true });
    } catch (error) {
        console.error('Erreur suppression filemanager stagiaire:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /stagiaire/filemanager/download/:fileId
 */
router.get('/filemanager/download/:fileId', async (req, res) => {
    const { fileId } = req.params;
    if (!UUID_REGEX_FMS.test(fileId)) return res.status(400).send('ID invalide');
    try {
        const result = await pool.query('SELECT * FROM filemanager_files WHERE id = $1', [fileId]);
        if (!result.rows[0]) return res.status(404).send('Fichier introuvable');
        const file = result.rows[0];
        if (file.stagiaire_id !== req.session.user.id) return res.status(403).send('Accès refusé');
        const filePath = path.join(UPLOADS_FM_BASE_S, file.stagiaire_id, file.filename);
        if (!validateFmPathS(filePath)) return res.status(400).send('Chemin invalide');
        if (!fs.existsSync(filePath)) return res.status(404).send('Fichier non trouvé sur le disque');
        res.download(filePath, file.original_name);
    } catch (error) {
        console.error('Erreur téléchargement filemanager stagiaire:', error);
        res.status(500).send('Erreur serveur');
    }
});

module.exports = router;
