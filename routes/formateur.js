const express = require('express');
const router = express.Router();
const db = require('../config/db');
const pool = require('../config/postgres');
const { isAuthenticated, isFormateur } = require('../middleware/auth');
const objectifsDb = require('../utils/objectifsDb');
const { generateObjectifsPedagogiques } = require('../services/aiService');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Configuration multer pour l'upload de fichiers
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const uploadDir = path.join(__dirname, '../uploads/ressources');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + '-' + file.originalname);
    }
});

const upload = multer({
    storage: storage
});

router.use(isAuthenticated, isFormateur);

/**
 * GET /formateur/onboarding
 */
router.get('/onboarding', (req, res) => {
    if (req.session.user.onboarding_complete) {
        return res.redirect('/formateur/dashboard');
    }
    res.render('formateur/onboarding', { user: req.session.user });
});

/**
 * POST /formateur/onboarding/complete
 */
router.post('/onboarding/complete', async (req, res) => {
    try {
        await pool.query('UPDATE users SET onboarding_complete = true WHERE id = $1', [req.session.user.id]);
        req.session.user.onboarding_complete = true;
        res.redirect('/formateur/dashboard');
    } catch (error) {
        console.error('Erreur onboarding complete:', error);
        res.redirect('/formateur/dashboard');
    }
});

// Guard: rediriger vers onboarding si pas complete
router.use((req, res, next) => {
    if (!req.session.user.onboarding_complete && req.path !== '/onboarding' && !req.path.startsWith('/onboarding/')) {
        return res.redirect('/formateur/onboarding');
    }
    next();
});

/**
 * GET /formateur/dashboard
 */
router.get('/dashboard', async (req, res) => {
    try {
        console.log('📊 Dashboard formateur - ID:', req.session.user.id);

        // Requête SQL avec JOIN au lieu de la syntaxe Supabase
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.formateur_id = $1
            AND i.statut = $2
            ORDER BY i.created_at DESC
        `;

        const result = await pool.query(query, [req.session.user.id, 'en_cours']);
        const inscriptions = result.rows;

        console.log(`✅ Inscriptions trouvées pour formateur: ${inscriptions?.length || 0}`);

        // Récupérer les données Qualiopi pour chaque inscription
        const inscriptionIds = inscriptions.map(i => i.id);
        let qualiopiMap = {};
        if (inscriptionIds.length > 0) {
            // Positionnements formateur
            const posResult = await pool.query(
                'SELECT inscription_id, statut FROM questionnaires_positionnement WHERE inscription_id = ANY($1)',
                [inscriptionIds]
            );
            // Auto-positionnements stagiaires
            const autoposResult = await pool.query(
                'SELECT inscription_id, statut FROM auto_positionnement_stagiaires WHERE inscription_id = ANY($1)',
                [inscriptionIds]
            );
            // Entretiens
            const entResult = await pool.query(
                'SELECT inscription_id, statut FROM comptes_rendus_entretien WHERE inscription_id = ANY($1)',
                [inscriptionIds]
            );
            // Satisfaction
            const satResult = await pool.query(
                'SELECT inscription_id FROM satisfaction_formateurs WHERE inscription_id = ANY($1)',
                [inscriptionIds]
            );

            inscriptionIds.forEach(id => {
                qualiopiMap[id] = { positionnement: null, auto_positionnement: null, entretien: null, satisfaction: false };
            });
            posResult.rows.forEach(r => { qualiopiMap[r.inscription_id].positionnement = r.statut; });
            autoposResult.rows.forEach(r => { qualiopiMap[r.inscription_id].auto_positionnement = r.statut; });
            entResult.rows.forEach(r => { qualiopiMap[r.inscription_id].entretien = r.statut; });
            satResult.rows.forEach(r => { qualiopiMap[r.inscription_id].satisfaction = true; });
        }

        res.render('formateur/dashboard', {
            inscriptions: inscriptions || [],
            qualiopiMap
        });
    } catch (error) {
        console.error('❌ Erreur dashboard formateur:', error);
        res.render('formateur/dashboard', {
            inscriptions: [],
            qualiopiMap: {}
        });
    }
});

/**
 * GET /formateur/calendrier
 */
router.get('/calendrier', async (req, res) => {
    try {
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.formateur_id = $1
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

        console.log('📅 Calendrier formateur - Inscriptions:', inscriptions.length);
        if (inscriptions.length > 0) {
            console.log('📋 Première inscription calendrier:', JSON.stringify(inscriptions[0], null, 2));
        }

        res.render('formateur/calendrier', {
            inscriptions: inscriptions
        });
    } catch (error) {
        console.error('Erreur calendrier formateur:', error);
        res.render('formateur/calendrier', {
            inscriptions: []
        });
    }
});

/**
 * GET /formateur/stagiaires
 */
router.get('/stagiaires', async (req, res) => {
    try {
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.formateur_id = $1
            ORDER BY i.created_at DESC
        `;

        const result = await pool.query(query, [req.session.user.id]);
        const inscriptions = result.rows || [];

        // Récupérer les données Qualiopi
        const inscriptionIds = inscriptions.map(i => i.id);
        let qualiopiMap = {};
        if (inscriptionIds.length > 0) {
            const posResult = await pool.query(
                'SELECT inscription_id, statut FROM questionnaires_positionnement WHERE inscription_id = ANY($1)',
                [inscriptionIds]
            );
            const entResult = await pool.query(
                'SELECT inscription_id, statut FROM comptes_rendus_entretien WHERE inscription_id = ANY($1)',
                [inscriptionIds]
            );

            inscriptionIds.forEach(id => {
                qualiopiMap[id] = { positionnement: null, entretien: null };
            });
            posResult.rows.forEach(r => { qualiopiMap[r.inscription_id].positionnement = r.statut; });
            entResult.rows.forEach(r => { qualiopiMap[r.inscription_id].entretien = r.statut; });
        }

        res.render('formateur/stagiaires', {
            inscriptions,
            qualiopiMap,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur stagiaires formateur:', error);
        res.render('formateur/stagiaires', {
            inscriptions: [],
            qualiopiMap: {},
            success: req.query.success,
            error: req.query.error
        });
    }
});

/**
 * POST /formateur/stagiaires/:inscriptionId/progression
 * Mettre à jour les heures effectuées d'un stagiaire
 */
router.post('/stagiaires/:inscriptionId/progression', async (req, res) => {
    try {
        const { inscriptionId } = req.params;
        const { heures_effectuees } = req.body;

        // Vérifier que l'inscription appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE id = $1 AND formateur_id = $2',
            [inscriptionId, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).redirect('/formateur/stagiaires?error=Non autorisé');
        }

        // Mettre à jour les heures effectuées
        await pool.query(
            'UPDATE inscriptions SET heures_effectuees = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
            [heures_effectuees, inscriptionId]
        );

        res.redirect('/formateur/stagiaires?success=Progression mise à jour avec succès');
    } catch (error) {
        console.error('Erreur mise à jour progression:', error);
        res.redirect('/formateur/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /formateur/evaluations/templates
 * API JSON: retourner les templates de commentaires
 */
router.get('/evaluations/templates', async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT * FROM evaluations_templates_commentaires
             WHERE formateur_id IS NULL OR formateur_id = $1
             ORDER BY categorie, ordre ASC`,
            [req.session.user.id]
        );
        res.json({ templates: result.rows });
    } catch (error) {
        console.error('Erreur templates:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /formateur/evaluations/templates
 * Creer un template personnel
 */
router.post('/evaluations/templates', async (req, res) => {
    try {
        const { categorie, texte } = req.body;
        const result = await pool.query(
            `INSERT INTO evaluations_templates_commentaires (formateur_id, categorie, texte, ordre)
             VALUES ($1, $2, $3, (SELECT COALESCE(MAX(ordre), 0) + 1 FROM evaluations_templates_commentaires WHERE formateur_id = $1))
             RETURNING *`,
            [req.session.user.id, categorie, texte]
        );
        res.json({ success: true, template: result.rows[0] });
    } catch (error) {
        console.error('Erreur creation template:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * DELETE /formateur/evaluations/templates/:id
 * Supprimer un template personnel
 */
router.delete('/evaluations/templates/:id', async (req, res) => {
    try {
        await pool.query(
            'DELETE FROM evaluations_templates_commentaires WHERE id = $1 AND formateur_id = $2',
            [req.params.id, req.session.user.id]
        );
        res.json({ success: true });
    } catch (error) {
        console.error('Erreur suppression template:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /formateur/evaluations/rapide/:formationId
 * Mode rapide card-by-card
 */
router.get('/evaluations/rapide/:formationId', async (req, res) => {
    try {
        const { formationId } = req.params;

        // Charger la formation
        const formationResult = await pool.query('SELECT * FROM formations WHERE id = $1', [formationId]);
        if (formationResult.rows.length === 0) {
            return res.status(404).render('error', { error: 'Formation non trouvee', message: '' });
        }
        const formation = formationResult.rows[0];

        // Charger les inscriptions avec stagiaires
        const inscResult = await pool.query(
            `SELECT i.*, row_to_json(s.*) as stagiaire
             FROM inscriptions i
             INNER JOIN users s ON i.stagiaire_id = s.id
             WHERE i.formateur_id = $1 AND i.formation_id = $2
             ORDER BY s.nom, s.prenom`,
            [req.session.user.id, formationId]
        );
        const inscriptions = inscResult.rows;

        // Charger les objectifs
        const objectifsResult = await pool.query(
            'SELECT * FROM objectifs_pedagogiques WHERE formation_id = $1 AND is_active = true ORDER BY ordre ASC',
            [formationId]
        );

        // Charger les evaluations existantes
        const evalResult = await pool.query(
            `SELECT e.*, json_agg(json_build_object('objectif_id', eo.objectif_id, 'statut', eo.statut, 'commentaire', eo.commentaire)) as objectifs_evals
             FROM evaluations e
             LEFT JOIN evaluations_objectifs eo ON eo.evaluation_id = e.id
             WHERE e.inscription_id = ANY($1)
             GROUP BY e.id`,
            [inscriptions.map(i => i.id)]
        );
        const evaluationsMap = {};
        evalResult.rows.forEach(e => { evaluationsMap[e.inscription_id] = e; });

        // Charger les templates
        const templatesResult = await pool.query(
            `SELECT * FROM evaluations_templates_commentaires
             WHERE formateur_id IS NULL OR formateur_id = $1
             ORDER BY categorie, ordre ASC`,
            [req.session.user.id]
        );

        res.render('formateur/evaluations-rapide', {
            formation,
            inscriptions,
            objectifs: objectifsResult.rows,
            evaluationsMap,
            templates: templatesResult.rows
        });
    } catch (error) {
        console.error('Erreur evaluations rapide:', error);
        res.status(500).render('error', { error: 'Erreur serveur', message: error.message });
    }
});

/**
 * GET /formateur/evaluations/groupe/:formationId
 * Mode groupe tableau inline
 */
router.get('/evaluations/groupe/:formationId', async (req, res) => {
    try {
        const { formationId } = req.params;

        const formationResult = await pool.query('SELECT * FROM formations WHERE id = $1', [formationId]);
        if (formationResult.rows.length === 0) {
            return res.status(404).render('error', { error: 'Formation non trouvee', message: '' });
        }
        const formation = formationResult.rows[0];

        const inscResult = await pool.query(
            `SELECT i.*, row_to_json(s.*) as stagiaire
             FROM inscriptions i
             INNER JOIN users s ON i.stagiaire_id = s.id
             WHERE i.formateur_id = $1 AND i.formation_id = $2
             ORDER BY s.nom, s.prenom`,
            [req.session.user.id, formationId]
        );

        const evalResult = await pool.query(
            `SELECT * FROM evaluations WHERE inscription_id = ANY($1)`,
            [inscResult.rows.map(i => i.id)]
        );
        const evaluationsMap = {};
        evalResult.rows.forEach(e => { evaluationsMap[e.inscription_id] = e; });

        const templatesResult = await pool.query(
            `SELECT * FROM evaluations_templates_commentaires
             WHERE formateur_id IS NULL OR formateur_id = $1
             ORDER BY categorie, ordre ASC`,
            [req.session.user.id]
        );

        res.render('formateur/evaluations-groupe', {
            formation,
            inscriptions: inscResult.rows,
            evaluationsMap,
            templates: templatesResult.rows
        });
    } catch (error) {
        console.error('Erreur evaluations groupe:', error);
        res.status(500).render('error', { error: 'Erreur serveur', message: error.message });
    }
});

/**
 * GET /formateur/evaluations
 * Page listant tous les stagiaires pour les évaluations, groupés par formation
 */
router.get('/evaluations', async (req, res) => {
    try {
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.formateur_id = $1
            ORDER BY f.nom, s.nom, s.prenom
        `;

        const result = await pool.query(query, [req.session.user.id]);
        const inscriptions = result.rows || [];

        // Pour chaque inscription, charger les stats depuis evaluations
        const inscriptionsAvecStats = await Promise.all(inscriptions.map(async (inscription) => {
            const objectifsResult = await pool.query(
                'SELECT COUNT(*) FROM objectifs_pedagogiques WHERE formation_id = $1 AND is_active = true',
                [inscription.formation.id]
            );
            const totalObjectifs = parseInt(objectifsResult.rows[0].count) || 0;

            // Chercher l'evaluation globale
            const evalResult = await pool.query(
                'SELECT * FROM evaluations WHERE inscription_id = $1',
                [inscription.id]
            );
            const evaluation = evalResult.rows[0];

            let acquis = 0, enCours = 0, nonAcquis = 0, evaluationsFaites = 0;
            if (evaluation) {
                const objResult = await pool.query(
                    'SELECT statut FROM evaluations_objectifs WHERE evaluation_id = $1',
                    [evaluation.id]
                );
                evaluationsFaites = objResult.rows.length;
                objResult.rows.forEach(eo => {
                    if (eo.statut === 'acquis') acquis++;
                    else if (eo.statut === 'en_cours') enCours++;
                    else if (eo.statut === 'non_acquis') nonAcquis++;
                });
            }

            return {
                ...inscription,
                evaluation,
                stats: { totalObjectifs, evaluationsFaites, acquis, enCours, nonAcquis }
            };
        }));

        // Grouper par formation
        const formations = {};
        inscriptionsAvecStats.forEach(insc => {
            const fId = insc.formation.id;
            if (!formations[fId]) {
                formations[fId] = {
                    formation: insc.formation,
                    inscriptions: [],
                    totalEvalues: 0,
                    totalStagiaires: 0
                };
            }
            formations[fId].inscriptions.push(insc);
            formations[fId].totalStagiaires++;
            if (insc.evaluation) formations[fId].totalEvalues++;
        });

        res.render('formateur/evaluations-liste', {
            formations: Object.values(formations),
            inscriptions: inscriptionsAvecStats
        });
    } catch (error) {
        console.error('Erreur evaluations formateur:', error);
        res.render('formateur/evaluations-liste', {
            formations: [],
            inscriptions: []
        });
    }
});

/**
 * GET /formateur/evaluations/:inscriptionId
 * Page d'évaluation des acquis pour un stagiaire
 */
router.get('/evaluations/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvee',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas acces.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Charger les autres stagiaires de la même formation (pour la navigation)
        const autresInscriptionsResult = await pool.query(`
            SELECT
                i.id,
                i.statut,
                row_to_json(s.*) as stagiaire,
                e.statut as eval_statut,
                (SELECT COUNT(*) FROM evaluations_objectifs eo2
                 INNER JOIN evaluations ev2 ON eo2.evaluation_id = ev2.id
                 WHERE ev2.inscription_id = i.id AND eo2.statut = 'acquis') as nb_acquis
            FROM inscriptions i
            INNER JOIN users s ON i.stagiaire_id = s.id
            LEFT JOIN evaluations e ON e.inscription_id = i.id
            WHERE i.formation_id = $1 AND i.formateur_id = $2
            ORDER BY s.nom ASC, s.prenom ASC
        `, [inscription.formation_id, req.session.user.id]);

        // Charger les objectifs pedagogiques
        const objectifsResult = await pool.query(
            'SELECT * FROM objectifs_pedagogiques WHERE formation_id = $1 AND is_active = true ORDER BY ordre ASC',
            [inscription.formation.id]
        );

        // Charger l'evaluation globale + objectifs
        const evalResult = await pool.query(
            'SELECT * FROM evaluations WHERE inscription_id = $1',
            [inscriptionId]
        );
        const evaluation = evalResult.rows[0] || null;

        const evaluationsMap = {};
        if (evaluation) {
            const eoResult = await pool.query(
                'SELECT * FROM evaluations_objectifs WHERE evaluation_id = $1',
                [evaluation.id]
            );
            eoResult.rows.forEach(eo => {
                evaluationsMap[eo.objectif_id] = eo;
            });
        }

        res.render('formateur/evaluations', {
            inscription,
            autresInscriptions: autresInscriptionsResult.rows || [],
            objectifs: objectifsResult.rows || [],
            evaluations: evaluationsMap,
            evaluation,
            success: req.query.success
        });
    } catch (error) {
        console.error('Erreur evaluations detail:', error.message, error.stack);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue lors du chargement de la page.'
        });
    }
});

/**
 * POST /formateur/evaluations
 * Creer ou mettre a jour une evaluation (nouveau modele)
 * Accepte: { inscription_id, note_globale, statut, commentaire, objectifs_evals[], duree_saisie_secondes }
 * OU mode legacy: { inscription_id, objectif_id, statut, commentaire } pour un seul objectif
 */
router.post('/evaluations', async (req, res) => {
    try {
        const { inscription_id, objectif_id, note_globale, statut, commentaire, objectifs_evals, duree_saisie_secondes } = req.body;

        // Verifier que l'inscription appartient au formateur
        const inscCheck = await pool.query(
            'SELECT id, stagiaire_id FROM inscriptions WHERE id = $1 AND formateur_id = $2',
            [inscription_id, req.session.user.id]
        );
        if (inscCheck.rows.length === 0) {
            return res.status(403).json({ error: 'Acces refuse' });
        }

        // Mode legacy: un seul objectif (compatibilite avec formulaire par objectif)
        if (objectif_id && !objectifs_evals) {
            // UPSERT evaluation globale
            let evalResult = await pool.query(
                'SELECT id FROM evaluations WHERE inscription_id = $1',
                [inscription_id]
            );
            let evaluationId;
            if (evalResult.rows.length > 0) {
                evaluationId = evalResult.rows[0].id;
                await pool.query(
                    'UPDATE evaluations SET updated_at = NOW() WHERE id = $1',
                    [evaluationId]
                );
            } else {
                const ins = await pool.query(
                    `INSERT INTO evaluations (inscription_id, formateur_id, statut) VALUES ($1, $2, 'en_cours') RETURNING id`,
                    [inscription_id, req.session.user.id]
                );
                evaluationId = ins.rows[0].id;
            }

            // UPSERT objectif
            await pool.query(
                `INSERT INTO evaluations_objectifs (evaluation_id, objectif_id, statut, commentaire)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (evaluation_id, objectif_id) DO UPDATE SET statut = $3, commentaire = $4`,
                [evaluationId, objectif_id, statut, commentaire || '']
            );

            return res.json({ success: true, evaluation_id: evaluationId });
        }

        // Mode complet: evaluation globale + objectifs
        const evalStatut = statut || 'en_cours';
        const evalNote = note_globale ? parseFloat(note_globale) : null;

        // UPSERT evaluation
        const existingEval = await pool.query(
            'SELECT id FROM evaluations WHERE inscription_id = $1',
            [inscription_id]
        );

        let evaluationId;
        if (existingEval.rows.length > 0) {
            evaluationId = existingEval.rows[0].id;
            await pool.query(
                `UPDATE evaluations SET note_globale = $1, statut = $2, commentaire = $3,
                 date_evaluation = CURRENT_DATE, duree_saisie_secondes = $4, updated_at = NOW()
                 WHERE id = $5`,
                [evalNote, evalStatut, commentaire || '', duree_saisie_secondes || null, evaluationId]
            );
        } else {
            const ins = await pool.query(
                `INSERT INTO evaluations (inscription_id, formateur_id, note_globale, statut, commentaire, duree_saisie_secondes)
                 VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
                [inscription_id, req.session.user.id, evalNote, evalStatut, commentaire || '', duree_saisie_secondes || null]
            );
            evaluationId = ins.rows[0].id;
        }

        // UPSERT objectifs si fournis
        if (objectifs_evals && objectifs_evals.length > 0) {
            for (const oe of objectifs_evals) {
                await pool.query(
                    `INSERT INTO evaluations_objectifs (evaluation_id, objectif_id, statut, commentaire)
                     VALUES ($1, $2, $3, $4)
                     ON CONFLICT (evaluation_id, objectif_id) DO UPDATE SET statut = $3, commentaire = $4`,
                    [evaluationId, oe.objectif_id, oe.statut, oe.commentaire || '']
                );
            }
        }

        res.json({ success: true, evaluation_id: evaluationId });
    } catch (error) {
        console.error('Erreur evaluation:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /formateur/evaluations/synthese/:inscriptionId
 * Synthese des evaluations pour un stagiaire
 */
router.get('/evaluations/synthese/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvee',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas acces.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Charger l'evaluation globale
        const evalResult = await pool.query(
            'SELECT * FROM evaluations WHERE inscription_id = $1',
            [inscriptionId]
        );
        const evaluation = evalResult.rows[0] || null;

        let evaluations = [];
        if (evaluation) {
            const eoQuery = `
                SELECT
                    eo.*,
                    o.titre as objectif_titre,
                    o.description as objectif_description
                FROM evaluations_objectifs eo
                INNER JOIN objectifs_pedagogiques o ON eo.objectif_id = o.id
                WHERE eo.evaluation_id = $1
                ORDER BY o.ordre ASC
            `;
            const eoResult = await pool.query(eoQuery, [evaluation.id]);
            evaluations = eoResult.rows;
        }

        const stats = {
            total: evaluations.length,
            acquis: evaluations.filter(e => e.statut === 'acquis').length,
            en_cours: evaluations.filter(e => e.statut === 'en_cours').length,
            non_acquis: evaluations.filter(e => e.statut === 'non_acquis').length,
            note_globale: evaluation ? evaluation.note_globale : null,
            commentaire_global: evaluation ? evaluation.commentaire : null
        };
        stats.taux_reussite = stats.total > 0 ? Math.round((stats.acquis / stats.total) * 100) : 0;

        res.render('formateur/evaluations-synthese', {
            inscription,
            evaluation,
            evaluations,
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
 * ========================================
 * POSITIONNEMENTS STAGIAIRES (consultation)
 * ========================================
 */

/**
 * GET /formateur/positionnements
 * Liste des auto-positionnements des stagiaires
 */
router.get('/positionnements', async (req, res) => {
    try {
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire,
                ap.id as ap_id, ap.statut as ap_statut, ap.besoin_amenagement, ap.detail_amenagement, ap.completed_at as ap_completed_at
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            LEFT JOIN auto_positionnement_stagiaires ap ON ap.inscription_id = i.id
            WHERE i.formateur_id = $1
            ORDER BY f.nom, s.nom, s.prenom
        `;
        const result = await pool.query(query, [req.session.user.id]);
        const inscriptions = result.rows;

        // Pour ceux qui ont un auto-positionnement, charger le niveau moyen
        for (let insc of inscriptions) {
            if (insc.ap_id) {
                const compResult = await pool.query(
                    `SELECT niveau FROM auto_positionnement_competences WHERE auto_positionnement_id = $1`,
                    [insc.ap_id]
                );
                const niveaux = { debutant: 1, intermediaire: 2, avance: 3, expert: 4 };
                const scores = compResult.rows.map(r => niveaux[r.niveau] || 0);
                insc.niveau_moyen = scores.length > 0 ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : null;
            }
        }

        res.render('formateur/positionnements', { inscriptions });
    } catch (error) {
        console.error('Erreur positionnements formateur:', error);
        res.render('formateur/positionnements', { inscriptions: [] });
    }
});

/**
 * GET /formateur/positionnements/:inscriptionId
 * Detail lecture seule d'un auto-positionnement
 */
router.get('/positionnements/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;
        const inscResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);
        if (inscResult.rows.length === 0) {
            return res.status(404).render('error', { error: 'Inscription non trouvee', message: '' });
        }
        const inscription = inscResult.rows[0];

        const apResult = await pool.query(
            'SELECT * FROM auto_positionnement_stagiaires WHERE inscription_id = $1',
            [inscriptionId]
        );
        const autoPositionnement = apResult.rows[0] || null;

        let competences = [], prerequisReponses = [], prerequisQuestions = [];
        if (autoPositionnement) {
            const compResult = await pool.query(
                'SELECT * FROM auto_positionnement_competences WHERE auto_positionnement_id = $1 ORDER BY ordre ASC',
                [autoPositionnement.id]
            );
            competences = compResult.rows;

            const prResult = await pool.query(
                `SELECT pr.*, fp.question
                 FROM positionnement_prerequis_reponses pr
                 INNER JOIN formations_prerequis fp ON fp.id = pr.prerequis_id
                 WHERE pr.auto_positionnement_id = $1`,
                [autoPositionnement.id]
            );
            prerequisReponses = prResult.rows;
        }

        const pqResult = await pool.query(
            'SELECT * FROM formations_prerequis WHERE formation_id = $1 ORDER BY ordre ASC',
            [inscription.formation_id]
        );
        prerequisQuestions = pqResult.rows;

        res.render('formateur/positionnement-resultats', {
            inscription,
            autoPositionnement,
            competences,
            prerequisQuestions,
            prerequisReponses
        });
    } catch (error) {
        console.error('Erreur positionnement detail:', error);
        res.status(500).render('error', { error: 'Erreur serveur', message: error.message });
    }
});

/**
 * GET /formateur/objectifs/:formationId
 * Gérer les objectifs pédagogiques d'une formation
 */
router.get('/objectifs/:formationId', async (req, res) => {
    try {
        const { formationId } = req.params;

        // Vérifier que le formateur a accès à cette formation
        const { data: inscriptions } = await db
            .from('inscriptions')
            .select('formation_id')
            .eq('formateur_id', req.session.user.id)
            .eq('formation_id', formationId)
            .limit(1);

        if (!inscriptions || inscriptions.length === 0) {
            return res.status(403).render('error', {
                error: 'Accès refusé',
                message: 'Vous n\'avez pas accès à cette formation.'
            });
        }

        // Récupérer la formation
        const { data: formation } = await db
            .from('formations')
            .select('*')
            .eq('id', formationId)
            .single();

        // Récupérer les objectifs via PostgreSQL direct
        const { data: objectifs, error: objectifsError } = await objectifsDb.getObjectifsByFormation(formationId);

        res.render('formateur/objectifs', {
            formation,
            objectifs: objectifs || []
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
 * POST /formateur/objectifs/generate/:formationId
 * Génère automatiquement les objectifs pédagogiques via IA
 */
router.post('/objectifs/generate/:formationId', async (req, res) => {
    try {
        const { formationId } = req.params;
        const { regenerate } = req.body;

        // Récupérer la formation
        const formationResult = await pool.query('SELECT * FROM formations WHERE id = $1', [formationId]);
        if (formationResult.rows.length === 0) {
            return res.status(404).json({ success: false, error: 'Formation introuvable' });
        }
        const formation = formationResult.rows[0];

        // Si regenerate=false et qu'il y a déjà des objectifs, refuser
        if (!regenerate) {
            const existing = await pool.query(
                'SELECT COUNT(*) FROM objectifs_pedagogiques WHERE formation_id = $1',
                [formationId]
            );
            if (parseInt(existing.rows[0].count) > 0) {
                return res.status(400).json({ success: false, error: 'Des objectifs existent déjà. Utiliser regenerate=true pour régénérer.' });
            }
        }

        // Générer via IA
        const generated = await generateObjectifsPedagogiques(formation);

        // Supprimer les anciens objectifs
        await pool.query('DELETE FROM objectifs_pedagogiques WHERE formation_id = $1', [formationId]);

        // Insérer les nouveaux
        for (const obj of generated) {
            await pool.query(
                'INSERT INTO objectifs_pedagogiques (formation_id, titre, description, ordre) VALUES ($1, $2, $3, $4)',
                [formationId, obj.titre, obj.description || null, obj.ordre || 0]
            );
        }

        res.json({ success: true, count: generated.length });
    } catch (error) {
        console.error('Erreur génération IA objectifs:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * POST /formateur/objectifs
 * Créer un objectif pédagogique
 */
router.post('/objectifs', async (req, res) => {
    try {
        const { formation_id, titre, description, ordre } = req.body;

        // Vérifier que le formateur a accès à cette formation
        const { data: inscriptions } = await db
            .from('inscriptions')
            .select('formation_id')
            .eq('formateur_id', req.session.user.id)
            .eq('formation_id', formation_id)
            .limit(1);

        if (!inscriptions || inscriptions.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        // Utiliser PostgreSQL direct pour contourner le cache PostgREST
        const { data, error } = await objectifsDb.createObjectif(
            formation_id,
            titre,
            description || null,
            parseInt(ordre) || 0
        );

        if (error) {
            console.error('Erreur création objectif:', error);
            return res.status(500).json({ error: error.message });
        }

        res.json({ success: true, data: [data] });
    } catch (error) {
        console.error('Erreur:', error);
        res.status(500).json({ error: 'Erreur lors de la création de l\'objectif' });
    }
});

/**
 * PUT /formateur/objectifs/:id
 * Mettre à jour un objectif pédagogique
 */
router.put('/objectifs/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { titre, description, ordre, is_active } = req.body;

        // Utiliser PostgreSQL direct pour contourner le cache PostgREST
        const { data, error } = await objectifsDb.updateObjectif(
            id,
            titre,
            description,
            parseInt(ordre),
            is_active === 'true' || is_active === true
        );

        if (error) {
            console.error('Erreur mise à jour objectif:', error);
            return res.status(500).json({ error: error.message });
        }

        res.json({ success: true, data: [data] });
    } catch (error) {
        console.error('Erreur:', error);
        res.status(500).json({ error: 'Erreur lors de la mise à jour de l\'objectif' });
    }
});

/**
 * DELETE /formateur/objectifs/:id
 * Supprimer un objectif pédagogique
 */
router.delete('/objectifs/:id', async (req, res) => {
    try {
        const { id } = req.params;

        // Utiliser PostgreSQL direct pour contourner le cache PostgREST
        const { error } = await objectifsDb.deleteObjectif(id);

        if (error) {
            console.error('Erreur suppression objectif:', error);
            return res.status(500).json({ error: error.message });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur:', error);
        res.status(500).json({ error: 'Erreur lors de la suppression de l\'objectif' });
    }
});

/**
 * POST /formateur/stagiaires/:inscriptionId/terminer
 * Marquer une formation comme terminée
 */
router.post('/stagiaires/:inscriptionId/terminer', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        // Vérifier que l'inscription appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE id = $1 AND formateur_id = $2',
            [inscriptionId, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).redirect('/formateur/stagiaires?error=Non autorisé');
        }

        // Mettre à jour le statut de l'inscription
        await pool.query(
            'UPDATE inscriptions SET statut = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
            ['terminee', inscriptionId]
        );

        res.redirect('/formateur/stagiaires?success=Formation marquée comme terminée');
    } catch (error) {
        console.error('Erreur terminer formation:', error);
        res.redirect('/formateur/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /formateur/supports
 * Page de gestion des supports de formation
 */
router.get('/supports', async (req, res) => {
    try {
        // Récupérer toutes les formations du formateur
        const formationsQuery = `
            SELECT DISTINCT f.*
            FROM formations f
            INNER JOIN inscriptions i ON f.id = i.formation_id
            WHERE i.formateur_id = $1
            ORDER BY f.nom ASC
        `;

        const formationsResult = await pool.query(formationsQuery, [req.session.user.id]);
        const formations = formationsResult.rows;

        // Récupérer toutes les ressources du formateur
        const ressourcesQuery = `
            SELECT
                r.*,
                f.nom as formation_titre
            FROM ressources_pedagogiques r
            INNER JOIN formations f ON r.formation_id = f.id
            WHERE r.formateur_id = $1
            ORDER BY r.created_at DESC
        `;

        const ressourcesResult = await pool.query(ressourcesQuery, [req.session.user.id]);
        const ressources = ressourcesResult.rows;

        const formateurId = req.session.user.id;
        // Stagiaires assignés via inscriptions
        const fmResult = await pool.query(`
            SELECT DISTINCT u.id, u.nom, u.prenom,
                   COUNT(f.id) as nb_fichiers
            FROM inscriptions i
            JOIN users u ON u.id = i.stagiaire_id
            LEFT JOIN filemanager_files f ON f.stagiaire_id = u.id
            WHERE i.formateur_id = $1 AND u.is_active = true
            GROUP BY u.id ORDER BY u.nom, u.prenom
        `, [formateurId]);
        const fmStagiaires = fmResult.rows;

        let fmFiles = [];
        let fmSelectedStagiaire = null;
        const fmStagiaireId = req.query.stagiaire_id;
        if (fmStagiaireId && /^[0-9a-f-]{36}$/.test(fmStagiaireId)) {
            // Vérifier accès
            const access = await pool.query(
                'SELECT 1 FROM inscriptions WHERE formateur_id = $1 AND stagiaire_id = $2 LIMIT 1',
                [formateurId, fmStagiaireId]
            );
            if (access.rows.length > 0) {
                const filesResult = await pool.query(`
                    SELECT fm.*, u.nom as uploader_nom, u.prenom as uploader_prenom
                    FROM filemanager_files fm
                    JOIN users u ON u.id = fm.uploader_id
                    WHERE fm.stagiaire_id = $1
                    ORDER BY fm.created_at DESC
                `, [fmStagiaireId]);
                fmFiles = filesResult.rows;
                const stagResult = await pool.query('SELECT id, nom, prenom FROM users WHERE id = $1', [fmStagiaireId]);
                fmSelectedStagiaire = stagResult.rows[0] || null;
            }
        }

        res.render('formateur/supports', {
            formations,
            ressources,
            fmStagiaires,
            fmFiles,
            fmSelectedStagiaire,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur supports formateur:', error);
        res.render('formateur/supports', {
            formations: [],
            ressources: [],
            fmStagiaires: [],
            fmFiles: [],
            fmSelectedStagiaire: null,
            success: req.query.success,
            error: req.query.error
        });
    }
});

/**
 * POST /formateur/supports/upload
 * Upload d'un fichier de support
 */
router.post('/supports/upload', upload.single('fichier'), async (req, res) => {
    try {
        const { formation_id, titre, description, categorie, visible_stagiaires } = req.body;

        if (!req.file) {
            return res.redirect('/formateur/supports?error=' + encodeURIComponent('Aucun fichier sélectionné'));
        }

        // Vérifier que le formateur a accès à cette formation
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE formateur_id = $1 AND formation_id = $2 LIMIT 1',
            [req.session.user.id, formation_id]
        );

        if (checkQuery.rows.length === 0) {
            // Supprimer le fichier uploadé
            fs.unlinkSync(req.file.path);
            return res.redirect('/formateur/supports?error=' + encodeURIComponent('Accès refusé à cette formation'));
        }

        // Déterminer le type de fichier
        const ext = path.extname(req.file.originalname).toLowerCase();
        let type = 'document';
        if (['.pdf'].includes(ext)) type = 'pdf';
        else if (['.jpg', '.jpeg', '.png', '.gif'].includes(ext)) type = 'image';
        else if (['.mp4', '.avi', '.mov'].includes(ext)) type = 'video';

        // Enregistrer en base de données
        const insertQuery = `
            INSERT INTO ressources_pedagogiques (
                formation_id,
                formateur_id,
                titre,
                description,
                type,
                fichier_url,
                taille_octets,
                categorie,
                visible_stagiaires
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING *
        `;

        const fichierUrl = '/uploads/ressources/' + req.file.filename;

        await pool.query(insertQuery, [
            formation_id,
            req.session.user.id,
            titre,
            description || null,
            type,
            fichierUrl,
            req.file.size,
            categorie || null,
            visible_stagiaires === 'true'
        ]);

        res.redirect('/formateur/supports?success=' + encodeURIComponent('Document ajouté avec succès'));
    } catch (error) {
        console.error('Erreur upload support:', error);
        // Supprimer le fichier en cas d'erreur
        if (req.file) {
            try {
                fs.unlinkSync(req.file.path);
            } catch (unlinkError) {
                console.error('Erreur suppression fichier:', unlinkError);
            }
        }
        res.redirect('/formateur/supports?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /formateur/supports/lien
 * Ajout d'un lien externe
 */
router.post('/supports/lien', async (req, res) => {
    try {
        const { formation_id, titre, description, lien_externe, categorie, visible_stagiaires } = req.body;

        // Vérifier que le formateur a accès à cette formation
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE formateur_id = $1 AND formation_id = $2 LIMIT 1',
            [req.session.user.id, formation_id]
        );

        if (checkQuery.rows.length === 0) {
            return res.redirect('/formateur/supports?error=' + encodeURIComponent('Accès refusé à cette formation'));
        }

        // Enregistrer en base de données
        const insertQuery = `
            INSERT INTO ressources_pedagogiques (
                formation_id,
                formateur_id,
                titre,
                description,
                type,
                lien_externe,
                categorie,
                visible_stagiaires
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *
        `;

        await pool.query(insertQuery, [
            formation_id,
            req.session.user.id,
            titre,
            description || null,
            'lien',
            lien_externe,
            categorie || null,
            visible_stagiaires === 'true'
        ]);

        res.redirect('/formateur/supports?success=' + encodeURIComponent('Lien ajouté avec succès'));
    } catch (error) {
        console.error('Erreur ajout lien:', error);
        res.redirect('/formateur/supports?error=' + encodeURIComponent(error.message));
    }
});

/**
 * DELETE /formateur/supports/:id
 * Supprimer une ressource
 */
router.delete('/supports/:id', async (req, res) => {
    try {
        const { id } = req.params;

        // Récupérer la ressource pour vérifier les droits et supprimer le fichier
        const ressourceQuery = await pool.query(
            'SELECT * FROM ressources_pedagogiques WHERE id = $1 AND formateur_id = $2',
            [id, req.session.user.id]
        );

        if (ressourceQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        const ressource = ressourceQuery.rows[0];

        // Supprimer le fichier physique si c'est un fichier uploadé
        if (ressource.fichier_url && !ressource.fichier_url.startsWith('http')) {
            const filePath = path.join(__dirname, '..', ressource.fichier_url);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        }

        // Supprimer en base de données
        await pool.query('DELETE FROM ressources_pedagogiques WHERE id = $1', [id]);

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur suppression ressource:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * PUT /formateur/supports/:id
 * Modifier une ressource
 */
router.put('/supports/:id', upload.single('fichier'), async (req, res) => {
    try {
        const { id } = req.params;
        const { titre, description, categorie, visible_stagiaires, type, lien_externe } = req.body;

        // Vérifier que la ressource appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM ressources_pedagogiques WHERE id = $1 AND formateur_id = $2',
            [id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        const ressource = checkQuery.rows[0];
        let updateFields = {
            titre,
            description: description || null,
            categorie: categorie || null,
            visible_stagiaires: visible_stagiaires === 'true' || visible_stagiaires === true
        };

        // Si c'est un lien et qu'on modifie le lien
        if (type === 'lien' && lien_externe) {
            updateFields.lien_externe = lien_externe;
        }

        // Si un nouveau fichier est uploadé
        if (req.file) {
            // Supprimer l'ancien fichier si c'est un fichier local
            if (ressource.fichier_url && !ressource.fichier_url.startsWith('http')) {
                const oldFilePath = path.join(__dirname, '..', ressource.fichier_url);
                if (fs.existsSync(oldFilePath)) {
                    fs.unlinkSync(oldFilePath);
                }
            }

            // Mettre à jour avec le nouveau fichier
            updateFields.fichier_url = '/uploads/' + req.file.filename;
            updateFields.taille_octets = req.file.size;

            // Déterminer le nouveau type si nécessaire
            const ext = path.extname(req.file.originalname).toLowerCase();
            if (['.pdf'].includes(ext)) updateFields.type = 'pdf';
            else if (['.jpg', '.jpeg', '.png', '.gif'].includes(ext)) updateFields.type = 'image';
            else if (['.mp4', '.avi', '.mov'].includes(ext)) updateFields.type = 'video';
        }

        // Construire la requête de mise à jour dynamiquement
        const setClause = Object.keys(updateFields).map((key, index) => `${key} = $${index + 1}`).join(', ');
        const values = Object.values(updateFields);
        values.push(id);

        const updateQuery = `
            UPDATE ressources_pedagogiques
            SET ${setClause},
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $${values.length}
            RETURNING *
        `;

        const result = await pool.query(updateQuery, values);

        res.json({ success: true, data: result.rows[0] });
    } catch (error) {
        console.error('Erreur modification ressource:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * ========================================
 * GESTION DES ABSENCES
 * ========================================
 */

/**
 * GET /formateur/absences
 * Page de gestion des absences
 */
router.get('/absences', async (req, res) => {
    try {
        // Récupérer toutes les inscriptions du formateur avec absences
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire,
                (
                    SELECT COALESCE(SUM(duree_heures), 0)
                    FROM absences
                    WHERE inscription_id = i.id
                ) as total_heures_absences,
                (
                    SELECT COUNT(*)
                    FROM absences
                    WHERE inscription_id = i.id
                    AND motif = 'non_justifiee'
                ) as absences_non_justifiees
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.formateur_id = $1
            ORDER BY i.created_at DESC
        `;

        const result = await pool.query(query, [req.session.user.id]);

        res.render('formateur/absences', {
            inscriptions: result.rows || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur absences formateur:', error);
        res.render('formateur/absences', {
            inscriptions: [],
            success: req.query.success,
            error: req.query.error
        });
    }
});

/**
 * GET /formateur/absences/:inscriptionId
 * Détail des absences d'un stagiaire
 */
router.get('/absences/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        // Récupérer l'inscription
        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer les absences
        const absencesQuery = `
            SELECT a.*
            FROM absences a
            WHERE a.inscription_id = $1
            ORDER BY a.date_absence DESC
        `;

        const absencesResult = await pool.query(absencesQuery, [inscriptionId]);

        // Calculer les statistiques
        const stats = {
            total: absencesResult.rows.length,
            justifiees: absencesResult.rows.filter(a => a.motif === 'justifiee').length,
            non_justifiees: absencesResult.rows.filter(a => a.motif === 'non_justifiee').length,
            retards: absencesResult.rows.filter(a => a.motif === 'retard').length,
            total_heures: absencesResult.rows.reduce((sum, a) => sum + (parseFloat(a.duree_heures) || 0), 0)
        };

        res.render('formateur/absences-detail', {
            inscription,
            absences: absencesResult.rows || [],
            stats,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur détail absences:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * POST /formateur/absences
 * Déclarer une absence
 */
router.post('/absences', async (req, res) => {
    try {
        const {
            inscription_id,
            date_absence,
            heure_debut,
            heure_fin,
            duree_heures,
            motif,
            commentaire
        } = req.body;

        // Vérifier que l'inscription appartient au formateur
        const checkQuery = await pool.query(
            'SELECT stagiaire_id FROM inscriptions WHERE id = $1 AND formateur_id = $2',
            [inscription_id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        const stagiaire_id = checkQuery.rows[0].stagiaire_id;

        // Insérer l'absence
        const insertQuery = `
            INSERT INTO absences (
                inscription_id,
                stagiaire_id,
                formateur_id,
                date_absence,
                heure_debut,
                heure_fin,
                duree_heures,
                motif,
                commentaire,
                created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING *
        `;

        const result = await pool.query(insertQuery, [
            inscription_id,
            stagiaire_id,
            req.session.user.id,
            date_absence,
            heure_debut || null,
            heure_fin || null,
            duree_heures,
            motif,
            commentaire || null,
            req.session.user.id
        ]);

        res.json({ success: true, data: result.rows[0] });
    } catch (error) {
        console.error('Erreur création absence:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * PUT /formateur/absences/:id
 * Modifier une absence
 */
router.put('/absences/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const {
            date_absence,
            heure_debut,
            heure_fin,
            duree_heures,
            motif,
            commentaire
        } = req.body;

        // Vérifier que l'absence appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM absences WHERE id = $1 AND formateur_id = $2',
            [id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        // Mettre à jour
        const updateQuery = `
            UPDATE absences
            SET date_absence = $1,
                heure_debut = $2,
                heure_fin = $3,
                duree_heures = $4,
                motif = $5,
                commentaire = $6,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $7
            RETURNING *
        `;

        const result = await pool.query(updateQuery, [
            date_absence,
            heure_debut || null,
            heure_fin || null,
            duree_heures,
            motif,
            commentaire || null,
            id
        ]);

        res.json({ success: true, data: result.rows[0] });
    } catch (error) {
        console.error('Erreur modification absence:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * DELETE /formateur/absences/:id
 * Supprimer une absence
 */
router.delete('/absences/:id', async (req, res) => {
    try {
        const { id } = req.params;

        // Vérifier que l'absence appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM absences WHERE id = $1 AND formateur_id = $2',
            [id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        // Supprimer
        await pool.query('DELETE FROM absences WHERE id = $1', [id]);

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur suppression absence:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * ========================================
 * RELEVÉ DE CONNEXIONS VISIO
 * ========================================
 */

/**
 * GET /formateur/connexions
 * Vue d'ensemble des connexions visio
 */
router.get('/connexions', async (req, res) => {
    try {
        // Récupérer toutes les inscriptions avec modalité distanciel ou hybride
        const query = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire,
                (
                    SELECT COUNT(*)
                    FROM connexions_visio cv
                    WHERE cv.inscription_id = i.id
                ) as total_connexions,
                (
                    SELECT COALESCE(SUM(duree_minutes), 0)
                    FROM connexions_visio cv
                    WHERE cv.inscription_id = i.id
                ) as total_minutes
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.formateur_id = $1
            AND i.modalite IN ('distanciel', 'hybride')
            ORDER BY i.created_at DESC
        `;

        const result = await pool.query(query, [req.session.user.id]);

        res.render('formateur/connexions', {
            inscriptions: result.rows || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur connexions formateur:', error);
        res.render('formateur/connexions', {
            inscriptions: [],
            success: req.query.success,
            error: req.query.error
        });
    }
});

/**
 * GET /formateur/connexions/:inscriptionId
 * Détail des connexions d'un stagiaire
 */
router.get('/connexions/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        // Récupérer l'inscription
        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer les connexions
        const connexionsQuery = `
            SELECT *
            FROM connexions_visio
            WHERE inscription_id = $1
            ORDER BY date_session DESC, heure_connexion DESC
        `;

        const connexionsResult = await pool.query(connexionsQuery, [inscriptionId]);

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

        res.render('formateur/connexions-detail', {
            inscription,
            connexions,
            stats,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur détail connexions:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * GET /formateur/connexions/export/:inscriptionId
 * Exporter le relevé de connexions en format texte
 */
router.get('/connexions/export/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        // Récupérer l'inscription
        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).send('Inscription non trouvée');
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer les connexions
        const connexionsQuery = `
            SELECT *
            FROM connexions_visio
            WHERE inscription_id = $1
            ORDER BY date_session ASC, heure_connexion ASC
        `;

        const connexionsResult = await pool.query(connexionsQuery, [inscriptionId]);
        const connexions = connexionsResult.rows || [];

        // Générer le contenu CSV
        let csv = 'Date Session,Heure Connexion,Heure Déconnexion,Durée (minutes)\n';
        connexions.forEach(c => {
            const dateSession = new Date(c.date_session).toLocaleDateString('fr-FR');
            const heureConnexion = new Date(c.heure_connexion).toLocaleTimeString('fr-FR');
            const heureDeconnexion = c.heure_deconnexion
                ? new Date(c.heure_deconnexion).toLocaleTimeString('fr-FR')
                : 'En cours';
            csv += `${dateSession},${heureConnexion},${heureDeconnexion},${c.duree_minutes || 'N/A'}\n`;
        });

        // Définir les headers pour téléchargement
        const filename = `connexions_${inscription.stagiaire.nom}_${inscription.stagiaire.prenom}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send('\uFEFF' + csv); // BOM UTF-8 pour Excel
    } catch (error) {
        console.error('Erreur export connexions:', error);
        res.status(500).send('Erreur lors de l\'export');
    }
});

/**
 * POST /formateur/inscriptions/:id/jours
 * Mettre à jour le nombre de jours effectués pour une inscription
 */
router.post('/inscriptions/:id/jours', async (req, res) => {
    try {
        const { id } = req.params;
        const { jours_effectues } = req.body;

        console.log(`📅 Mise à jour jours pour inscription ${id}: ${jours_effectues}`);

        // Vérifier que l'inscription appartient bien au formateur connecté
        const checkQuery = `
            SELECT i.*
            FROM inscriptions i
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const checkResult = await pool.query(checkQuery, [id, req.session.user.id]);

        if (checkResult.rows.length === 0) {
            return res.status(403).json({
                success: false,
                error: 'Inscription non trouvée ou non autorisée'
            });
        }

        const inscription = checkResult.rows[0];
        const nombreJoursMax = inscription.nombre_jours || 1;

        // Valider le nombre de jours
        if (jours_effectues < 0 || jours_effectues > nombreJoursMax) {
            return res.status(400).json({
                success: false,
                error: `Le nombre de jours doit être entre 0 et ${nombreJoursMax}`
            });
        }

        // Mettre à jour les jours effectués
        await pool.query(
            'UPDATE inscriptions SET jours_effectues = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
            [jours_effectues, id]
        );

        console.log(`✅ Jours mis à jour: ${jours_effectues}/${nombreJoursMax}`);

        res.json({ success: true });
    } catch (error) {
        console.error('❌ Erreur mise à jour jours:', error);
        res.status(500).json({
            success: false,
            error: 'Erreur lors de la mise à jour'
        });
    }
});

/**
 * POST /formateur/inscriptions/:id/heures
 * Mettre à jour le nombre d'heures effectuées pour une inscription
 */
router.post('/inscriptions/:id/heures', async (req, res) => {
    try {
        const { id } = req.params;
        const { heures_effectuees } = req.body;

        console.log(`⏰ Mise à jour heures pour inscription ${id}: ${heures_effectuees}h`);

        // Vérifier que l'inscription appartient bien au formateur connecté
        const checkQuery = `
            SELECT i.*,
                   f.duree_heures as formation_duree_heures,
                   f.heures_par_jour as formation_heures_par_jour,
                   f.nombre_jours as formation_nombre_jours
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const checkResult = await pool.query(checkQuery, [id, req.session.user.id]);

        if (checkResult.rows.length === 0) {
            return res.status(403).json({
                success: false,
                error: 'Inscription non trouvée ou non autorisée'
            });
        }

        const inscription = checkResult.rows[0];
        const dureeMax = inscription.formation_duree_heures;
        const heuresParJour = inscription.formation_heures_par_jour || 7;
        const nombreJoursFormation = inscription.formation_nombre_jours || 1;

        // Valider le nombre d'heures
        if (heures_effectuees < 0 || heures_effectuees > dureeMax) {
            return res.status(400).json({
                success: false,
                error: `Le nombre d'heures doit être entre 0 et ${dureeMax}`
            });
        }

        // Calculer les heures restantes
        const heures_restantes = Math.max(0, dureeMax - heures_effectuees);

        // Calculer automatiquement le nombre de jours effectués
        // jours_effectues = heures_effectuees / heures_par_jour (arrondi à l'entier supérieur)
        const jours_effectues = Math.min(
            Math.ceil(heures_effectuees / heuresParJour),
            nombreJoursFormation
        );

        // Mettre à jour les heures effectuées, restantes et les jours effectués
        await pool.query(
            `UPDATE inscriptions
             SET heures_effectuees = $1,
                 heures_restantes = $2,
                 jours_effectues = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $4`,
            [heures_effectuees, heures_restantes, jours_effectues, id]
        );

        console.log(`✅ Heures mises à jour: ${heures_effectuees}h / ${dureeMax}h (${heures_restantes}h restantes) - Jours: ${jours_effectues}/${nombreJoursFormation}`);

        res.json({ success: true });
    } catch (error) {
        console.error('❌ Erreur mise à jour heures:', error);
        res.status(500).json({
            success: false,
            error: 'Erreur lors de la mise à jour'
        });
    }
});

/**
 * GET /formateur/presence
 * Feuille d'émargement formateur + suivi stagiaires
 */
router.get('/presence', async (req, res) => {
    try {
        // Récupérer les inscriptions en cours du formateur
        const inscriptionsQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.formateur_id = $1
            AND i.statut = 'en_cours'
            ORDER BY f.nom ASC, s.nom ASC
        `;
        const inscriptionsResult = await pool.query(inscriptionsQuery, [req.session.user.id]);
        const inscriptions = inscriptionsResult.rows || [];

        // Récupérer toutes les signatures du jour pour ces inscriptions
        const inscriptionIds = inscriptions.map(i => i.id);
        let allSignatures = [];
        if (inscriptionIds.length > 0) {
            const sigQuery = `
                SELECT sp.*, u.nom as user_nom, u.prenom as user_prenom
                FROM signatures_presence sp
                INNER JOIN users u ON sp.user_id = u.id
                WHERE sp.inscription_id = ANY($1)
                AND sp.date_presence = CURRENT_DATE
            `;
            const sigResult = await pool.query(sigQuery, [inscriptionIds]);
            allSignatures = sigResult.rows || [];
        }

        // Mapper les signatures par inscription_id > user_id > type
        const signaturesMap = {};
        allSignatures.forEach(sig => {
            if (!signaturesMap[sig.inscription_id]) signaturesMap[sig.inscription_id] = {};
            if (!signaturesMap[sig.inscription_id][sig.user_id]) signaturesMap[sig.inscription_id][sig.user_id] = {};
            signaturesMap[sig.inscription_id][sig.user_id][sig.type_signature] = sig;
        });

        // Signatures propres du formateur
        const formateurSigQuery = `
            SELECT * FROM signatures_presence
            WHERE user_id = $1 AND date_presence = CURRENT_DATE
        `;
        const formateurSigResult = await pool.query(formateurSigQuery, [req.session.user.id]);
        const formateurSignatures = {};
        (formateurSigResult.rows || []).forEach(sig => {
            const key = sig.inscription_id + '_' + sig.type_signature;
            formateurSignatures[key] = sig;
        });

        // Grouper les inscriptions par formation
        const formationsMap = {};
        inscriptions.forEach(insc => {
            const fId = insc.formation_id;
            if (!formationsMap[fId]) {
                formationsMap[fId] = {
                    formation: insc.formation,
                    inscriptions: []
                };
            }
            formationsMap[fId].inscriptions.push(insc);
        });
        const formations = Object.values(formationsMap);

        res.render('formateur/presence', {
            formations,
            signaturesMap,
            formateurSignatures,
            formateurId: req.session.user.id,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur presence formateur:', error);
        res.render('formateur/presence', {
            formations: [],
            signaturesMap: {},
            formateurSignatures: {},
            formateurId: req.session.user.id,
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * POST /formateur/presence/signer
 * Enregistrer signature formateur
 */
router.post('/presence/signer', async (req, res) => {
    try {
        const { inscription_id, type_signature, signature_data } = req.body;

        if (!inscription_id || !type_signature || !signature_data) {
            return res.status(400).json({ success: false, message: 'Données manquantes' });
        }

        // Vérifier que l'inscription est bien liée au formateur
        const check = await pool.query(
            'SELECT id FROM inscriptions WHERE id = $1 AND formateur_id = $2 AND statut = $3',
            [inscription_id, req.session.user.id, 'en_cours']
        );
        if (check.rows.length === 0) {
            return res.status(403).json({ success: false, message: 'Inscription non trouvée' });
        }

        const insertQuery = `
            INSERT INTO signatures_presence (inscription_id, user_id, user_role, date_presence, type_signature, signature_data, heure_signature, ip_address, user_agent)
            VALUES ($1, $2, 'formateur', CURRENT_DATE, $3, $4, NOW(), $5, $6)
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
        if (error.code === '23505') {
            return res.status(409).json({ success: false, message: 'Vous avez déjà signé' });
        }
        console.error('Erreur signature formateur:', error);
        res.status(500).json({ success: false, message: 'Erreur serveur' });
    }
});

/**
 * ========================================
 * QUESTIONNAIRE DE POSITIONNEMENT (Qualiopi NC #4, #5)
 * ========================================
 */

/**
 * GET /formateur/positionnement/:inscriptionId
 * Formulaire de positionnement
 */
router.get('/positionnement/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        // Récupérer l'inscription avec les infos du stagiaire et de la formation
        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer le questionnaire existant ou null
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

        // Récupérer les objectifs pédagogiques de la formation
        const objectifsResult = await pool.query(
            'SELECT * FROM objectifs_pedagogiques WHERE formation_id = $1 AND is_active = true ORDER BY ordre ASC',
            [inscription.formation.id]
        );

        // Récupérer l'auto-positionnement du stagiaire (lecture seule)
        const autoposResult = await pool.query(
            'SELECT * FROM auto_positionnement_stagiaires WHERE inscription_id = $1',
            [inscriptionId]
        );
        const autoPositionnement = autoposResult.rows[0] || null;

        let autoCompetences = [];
        let autoPrerequisReponses = [];

        if (autoPositionnement) {
            const autoCompResult = await pool.query(
                'SELECT apc.*, op.titre as objectif_titre FROM auto_positionnement_competences apc LEFT JOIN objectifs_pedagogiques op ON apc.objectif_id = op.id WHERE apc.auto_positionnement_id = $1 ORDER BY apc.ordre ASC',
                [autoPositionnement.id]
            );
            autoCompetences = autoCompResult.rows;

            const autoPrereqResult = await pool.query(
                `SELECT ppr.*, fp.question FROM positionnement_prerequis_reponses ppr
                 INNER JOIN formations_prerequis fp ON ppr.prerequis_id = fp.id
                 WHERE ppr.auto_positionnement_id = $1`,
                [autoPositionnement.id]
            );
            autoPrerequisReponses = autoPrereqResult.rows;
        }

        res.render('formateur/positionnement', {
            inscription,
            questionnaire,
            prerequis,
            competences,
            objectifs: objectifsResult.rows || [],
            autoPositionnement,
            autoCompetences,
            autoPrerequisReponses,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur positionnement:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * POST /formateur/positionnement
 * Le formateur valide le positionnement du stagiaire + ajoute un commentaire optionnel
 */
router.post('/positionnement', async (req, res) => {
    try {
        const { inscription_id, commentaire_formateur, valider } = req.body;

        // Vérifier que l'inscription appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE id = $1 AND formateur_id = $2',
            [inscription_id, req.session.user.id]
        );
        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }
        const inscription = checkQuery.rows[0];

        const statut = valider ? 'complete' : 'en_cours';
        const completedAt = valider ? new Date().toISOString() : null;

        // UPSERT questionnaire (commentaire + statut seulement)
        const existingResult = await pool.query(
            'SELECT id FROM questionnaires_positionnement WHERE inscription_id = $1',
            [inscription_id]
        );

        let questionnaireId;
        if (existingResult.rows.length > 0) {
            questionnaireId = existingResult.rows[0].id;
            await pool.query(
                `UPDATE questionnaires_positionnement
                 SET commentaire_formateur = $1, statut = $2, completed_at = $3, updated_at = NOW()
                 WHERE id = $4`,
                [commentaire_formateur || null, statut, completedAt, questionnaireId]
            );
        } else {
            const insertResult = await pool.query(
                `INSERT INTO questionnaires_positionnement
                 (inscription_id, stagiaire_id, formateur_id, commentaire_formateur, statut, completed_at)
                 VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
                [inscription_id, inscription.stagiaire_id, req.session.user.id,
                 commentaire_formateur || null, statut, completedAt]
            );
            questionnaireId = insertResult.rows[0].id;
        }

        res.json({ success: true, questionnaire_id: questionnaireId });
    } catch (error) {
        console.error('Erreur sauvegarde positionnement:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /formateur/positionnement/:id/complete
 * Marquer le questionnaire comme complété
 */
router.post('/positionnement/:id/complete', async (req, res) => {
    try {
        const { id } = req.params;

        // Vérifier que le questionnaire appartient au formateur
        const checkQuery = await pool.query(
            'SELECT qp.* FROM questionnaires_positionnement qp INNER JOIN inscriptions i ON qp.inscription_id = i.id WHERE qp.id = $1 AND i.formateur_id = $2',
            [id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        await pool.query(
            `UPDATE questionnaires_positionnement SET statut = 'complete', completed_at = NOW(), updated_at = NOW() WHERE id = $1`,
            [id]
        );

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur completion positionnement:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * ========================================
 * COMPTE-RENDU D'ENTRETIEN (Qualiopi NC #2)
 * ========================================
 */

/**
 * GET /formateur/entretien/:inscriptionId
 * Formulaire d'entretien
 */
router.get('/entretien/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer l'entretien existant
        const entretienResult = await pool.query(
            'SELECT * FROM comptes_rendus_entretien WHERE inscription_id = $1',
            [inscriptionId]
        );
        const entretien = entretienResult.rows[0] || null;

        res.render('formateur/entretien', {
            inscription,
            entretien,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur entretien formateur:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * POST /formateur/entretien
 * Sauvegarder le compte-rendu d'entretien
 */
router.post('/entretien', async (req, res) => {
    try {
        const {
            inscription_id,
            besoins_identifies,
            objectifs_convenus,
            modalites,
            observations,
            besoin_amenagement,
            detail_amenagement,
            date_entretien
        } = req.body;

        // Vérifier que l'inscription appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE id = $1 AND formateur_id = $2',
            [inscription_id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        const inscription = checkQuery.rows[0];

        // Vérifier si un entretien existe déjà
        const existingResult = await pool.query(
            'SELECT * FROM comptes_rendus_entretien WHERE inscription_id = $1',
            [inscription_id]
        );

        let entretienId;

        if (existingResult.rows.length > 0) {
            entretienId = existingResult.rows[0].id;
            await pool.query(
                `UPDATE comptes_rendus_entretien
                 SET besoins_identifies = $1, objectifs_convenus = $2, modalites = $3,
                     observations = $4, besoin_amenagement = $5, detail_amenagement = $6,
                     date_entretien = $7, updated_at = NOW()
                 WHERE id = $8`,
                [besoins_identifies, objectifs_convenus, modalites, observations || null,
                 besoin_amenagement || false, detail_amenagement || null,
                 date_entretien || new Date().toISOString().split('T')[0], entretienId]
            );
        } else {
            const insertResult = await pool.query(
                `INSERT INTO comptes_rendus_entretien
                 (inscription_id, formateur_id, stagiaire_id, besoins_identifies, objectifs_convenus,
                  modalites, observations, besoin_amenagement, detail_amenagement, date_entretien)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
                [inscription_id, req.session.user.id, inscription.stagiaire_id,
                 besoins_identifies, objectifs_convenus, modalites, observations || null,
                 besoin_amenagement || false, detail_amenagement || null,
                 date_entretien || new Date().toISOString().split('T')[0]]
            );
            entretienId = insertResult.rows[0].id;
        }

        res.json({ success: true, entretien_id: entretienId });
    } catch (error) {
        console.error('Erreur sauvegarde entretien:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /formateur/entretien/:id/signer
 * Signature formateur sur l'entretien (AJAX)
 */
router.post('/entretien/:id/signer', async (req, res) => {
    try {
        const { id } = req.params;
        const { signature_data } = req.body;

        if (!signature_data) {
            return res.status(400).json({ error: 'Signature manquante' });
        }

        // Vérifier que l'entretien appartient au formateur
        const checkQuery = await pool.query(
            'SELECT cre.* FROM comptes_rendus_entretien cre WHERE cre.id = $1 AND cre.formateur_id = $2',
            [id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        await pool.query(
            `UPDATE comptes_rendus_entretien
             SET signature_formateur = $1, date_signature_formateur = NOW(), updated_at = NOW()
             WHERE id = $2`,
            [signature_data, id]
        );

        // Si le stagiaire a déjà signé, passer en statut 'signe'
        const entretien = checkQuery.rows[0];
        if (entretien.signature_stagiaire) {
            await pool.query(
                `UPDATE comptes_rendus_entretien SET statut = 'signe', updated_at = NOW() WHERE id = $1`,
                [id]
            );
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur signature entretien formateur:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * ========================================
 * SATISFACTION FORMATEURS (Qualiopi NC #10)
 * ========================================
 */

/**
 * GET /formateur/satisfaction/:inscriptionId
 * Formulaire de satisfaction (inscriptions terminées uniquement)
 */
router.get('/satisfaction/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            WHERE i.id = $1 AND i.formateur_id = $2
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscriptionId, req.session.user.id]);

        if (inscriptionResult.rows.length === 0) {
            return res.status(404).render('error', {
                error: 'Inscription non trouvée',
                message: 'Cette inscription n\'existe pas ou vous n\'y avez pas accès.'
            });
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer la satisfaction existante
        const satisfactionResult = await pool.query(
            'SELECT * FROM satisfaction_formateurs WHERE inscription_id = $1',
            [inscriptionId]
        );
        const satisfaction = satisfactionResult.rows[0] || null;

        res.render('formateur/satisfaction', {
            inscription,
            satisfaction,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur satisfaction formateur:', error);
        res.status(500).render('error', {
            error: 'Erreur serveur',
            message: 'Une erreur est survenue.'
        });
    }
});

/**
 * POST /formateur/satisfaction
 * Sauvegarder le questionnaire de satisfaction
 */
router.post('/satisfaction', async (req, res) => {
    try {
        const {
            inscription_id,
            note_conditions_travail, commentaire_conditions_travail,
            note_qualite_stagiaires, commentaire_qualite_stagiaires,
            note_support_capdeveo, commentaire_support_capdeveo,
            note_materiel_pedagogique, commentaire_materiel_pedagogique,
            note_organisation_generale, commentaire_organisation_generale,
            commentaire_global, suggestions_amelioration
        } = req.body;

        // Vérifier que l'inscription appartient au formateur
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE id = $1 AND formateur_id = $2',
            [inscription_id, req.session.user.id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        // Vérifier si une satisfaction existe déjà
        const existingResult = await pool.query(
            'SELECT * FROM satisfaction_formateurs WHERE inscription_id = $1',
            [inscription_id]
        );

        if (existingResult.rows.length > 0) {
            await pool.query(
                `UPDATE satisfaction_formateurs
                 SET note_conditions_travail = $1, commentaire_conditions_travail = $2,
                     note_qualite_stagiaires = $3, commentaire_qualite_stagiaires = $4,
                     note_support_capdeveo = $5, commentaire_support_capdeveo = $6,
                     note_materiel_pedagogique = $7, commentaire_materiel_pedagogique = $8,
                     note_organisation_generale = $9, commentaire_organisation_generale = $10,
                     commentaire_global = $11, suggestions_amelioration = $12
                 WHERE inscription_id = $13`,
                [
                    parseInt(note_conditions_travail) || null, commentaire_conditions_travail || null,
                    parseInt(note_qualite_stagiaires) || null, commentaire_qualite_stagiaires || null,
                    parseInt(note_support_capdeveo) || null, commentaire_support_capdeveo || null,
                    parseInt(note_materiel_pedagogique) || null, commentaire_materiel_pedagogique || null,
                    parseInt(note_organisation_generale) || null, commentaire_organisation_generale || null,
                    commentaire_global || null, suggestions_amelioration || null,
                    inscription_id
                ]
            );
        } else {
            await pool.query(
                `INSERT INTO satisfaction_formateurs
                 (inscription_id, formateur_id, note_conditions_travail, commentaire_conditions_travail,
                  note_qualite_stagiaires, commentaire_qualite_stagiaires,
                  note_support_capdeveo, commentaire_support_capdeveo,
                  note_materiel_pedagogique, commentaire_materiel_pedagogique,
                  note_organisation_generale, commentaire_organisation_generale,
                  commentaire_global, suggestions_amelioration)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
                [
                    inscription_id, req.session.user.id,
                    parseInt(note_conditions_travail) || null, commentaire_conditions_travail || null,
                    parseInt(note_qualite_stagiaires) || null, commentaire_qualite_stagiaires || null,
                    parseInt(note_support_capdeveo) || null, commentaire_support_capdeveo || null,
                    parseInt(note_materiel_pedagogique) || null, commentaire_materiel_pedagogique || null,
                    parseInt(note_organisation_generale) || null, commentaire_organisation_generale || null,
                    commentaire_global || null, suggestions_amelioration || null
                ]
            );
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Erreur sauvegarde satisfaction:', error);
        res.status(500).json({ error: error.message });
    }
});

// ============================================================
// FILEMANAGER - Formateur
// ============================================================

const UUID_REGEX_FM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPLOADS_FM_BASE_F = path.join(__dirname, '../uploads/filemanager');

function validateFmPathF(filePath) {
    return path.resolve(filePath).startsWith(path.resolve(UPLOADS_FM_BASE_F));
}

const fmStorageFormateur = multer.diskStorage({
    destination: function (req, file, cb) {
        const stagiaireId = req.params.stagiaireId;
        if (!UUID_REGEX_FM.test(stagiaireId)) return cb(new Error('Invalid stagiaire ID'));
        const dir = path.join(UPLOADS_FM_BASE_F, stagiaireId);
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: function (req, file, cb) {
        const ts = Date.now();
        const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, ts + '_' + safe);
    }
});
const fmUploadFormateur = multer({ storage: fmStorageFormateur, limits: { fileSize: 20 * 1024 * 1024 } });

async function checkFormateurStagiaireAccess(formateurId, stagiaireId, pool) {
    const result = await pool.query(
        'SELECT id FROM inscriptions WHERE formateur_id = $1 AND stagiaire_id = $2 LIMIT 1',
        [formateurId, stagiaireId]
    );
    return result.rows.length > 0;
}

/**
 * GET /formateur/filemanager
 */
router.get('/filemanager', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT DISTINCT u.id, u.nom, u.prenom, u.email,
                   COUNT(f.id)::int AS file_count
            FROM inscriptions i
            JOIN users u ON u.id = i.stagiaire_id
            LEFT JOIN filemanager_files f ON f.stagiaire_id = u.id
            WHERE i.formateur_id = $1
            GROUP BY u.id, u.nom, u.prenom, u.email
            ORDER BY u.nom, u.prenom
        `, [req.session.user.id]);
        res.render('formateur/filemanager', { stagiaires: result.rows, selectedStagiaire: null, files: [] });
    } catch (error) {
        console.error('Erreur filemanager formateur:', error);
        res.render('formateur/filemanager', { stagiaires: [], selectedStagiaire: null, files: [], error: error.message });
    }
});

/**
 * DELETE /formateur/filemanager/file/:fileId
 * (déclaré avant /:stagiaireId pour éviter les conflits de routes)
 */
router.delete('/filemanager/file/:fileId', async (req, res) => {
    const { fileId } = req.params;
    if (!UUID_REGEX_FM.test(fileId)) return res.status(400).json({ error: 'ID invalide' });
    try {
        const result = await pool.query('SELECT * FROM filemanager_files WHERE id = $1', [fileId]);
        if (!result.rows[0]) return res.status(404).json({ error: 'Fichier introuvable' });
        const file = result.rows[0];
        // Vérifier que le formateur a accès à ce stagiaire
        const hasAccess = await checkFormateurStagiaireAccess(req.session.user.id, file.stagiaire_id, pool);
        if (!hasAccess) return res.status(403).json({ error: 'Accès refusé' });
        const filePath = path.join(UPLOADS_FM_BASE_F, file.stagiaire_id, file.filename);
        if (!validateFmPathF(filePath)) return res.status(400).json({ error: 'Chemin invalide' });
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        await pool.query('DELETE FROM filemanager_files WHERE id = $1', [fileId]);
        res.json({ success: true });
    } catch (error) {
        console.error('Erreur suppression filemanager formateur:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /formateur/filemanager/download/:fileId
 * (déclaré avant /:stagiaireId pour éviter les conflits de routes)
 */
router.get('/filemanager/download/:fileId', async (req, res) => {
    const { fileId } = req.params;
    if (!UUID_REGEX_FM.test(fileId)) return res.status(400).send('ID invalide');
    try {
        const result = await pool.query('SELECT * FROM filemanager_files WHERE id = $1', [fileId]);
        if (!result.rows[0]) return res.status(404).send('Fichier introuvable');
        const file = result.rows[0];
        const hasAccess = await checkFormateurStagiaireAccess(req.session.user.id, file.stagiaire_id, pool);
        if (!hasAccess) return res.status(403).send('Accès refusé');
        const filePath = path.join(UPLOADS_FM_BASE_F, file.stagiaire_id, file.filename);
        if (!validateFmPathF(filePath)) return res.status(400).send('Chemin invalide');
        if (!fs.existsSync(filePath)) return res.status(404).send('Fichier non trouvé sur le disque');
        res.download(filePath, file.original_name);
    } catch (error) {
        console.error('Erreur téléchargement filemanager formateur:', error);
        res.status(500).send('Erreur serveur');
    }
});

/**
 * GET /formateur/filemanager/:stagiaireId
 */
router.get('/filemanager/:stagiaireId', async (req, res) => {
    const { stagiaireId } = req.params;
    if (!UUID_REGEX_FM.test(stagiaireId)) return res.redirect('/formateur/filemanager');
    try {
        const hasAccess = await checkFormateurStagiaireAccess(req.session.user.id, stagiaireId, pool);
        if (!hasAccess) return res.redirect('/formateur/filemanager');
        const [stagiaireRes, stagiairesRes, filesRes] = await Promise.all([
            pool.query('SELECT id, nom, prenom, email FROM users WHERE id = $1', [stagiaireId]),
            pool.query(`
                SELECT DISTINCT u.id, u.nom, u.prenom, u.email,
                       COUNT(f.id)::int AS file_count
                FROM inscriptions i
                JOIN users u ON u.id = i.stagiaire_id
                LEFT JOIN filemanager_files f ON f.stagiaire_id = u.id
                WHERE i.formateur_id = $1
                GROUP BY u.id, u.nom, u.prenom, u.email
                ORDER BY u.nom, u.prenom
            `, [req.session.user.id]),
            pool.query(`
                SELECT fm.*, u.nom AS uploader_nom, u.prenom AS uploader_prenom
                FROM filemanager_files fm
                JOIN users u ON u.id = fm.uploader_id
                WHERE fm.stagiaire_id = $1
                ORDER BY fm.created_at DESC
            `, [stagiaireId])
        ]);
        res.render('formateur/filemanager', {
            stagiaires: stagiairesRes.rows,
            selectedStagiaire: stagiaireRes.rows[0] || null,
            files: filesRes.rows
        });
    } catch (error) {
        console.error('Erreur filemanager formateur stagiaire:', error);
        res.redirect('/formateur/filemanager');
    }
});

/**
 * POST /formateur/filemanager/:stagiaireId/upload
 */
router.post('/filemanager/:stagiaireId/upload', fmUploadFormateur.single('fichier'), async (req, res) => {
    const { stagiaireId } = req.params;
    if (!UUID_REGEX_FM.test(stagiaireId)) return res.redirect('/formateur/supports?tab=fichiers');
    try {
        const hasAccess = await checkFormateurStagiaireAccess(req.session.user.id, stagiaireId, pool);
        if (!hasAccess) {
            if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            return res.redirect('/formateur/supports?tab=fichiers');
        }
        if (!req.file) return res.redirect('/formateur/supports?tab=fichiers&stagiaire_id=' + stagiaireId + '&error=Aucun fichier');
        if (!validateFmPathF(req.file.path)) {
            fs.unlinkSync(req.file.path);
            return res.redirect('/formateur/supports?tab=fichiers&stagiaire_id=' + stagiaireId + '&error=Chemin invalide');
        }
        await pool.query(`
            INSERT INTO filemanager_files (stagiaire_id, uploader_id, uploader_role, filename, original_name, size_bytes, mime_type)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [stagiaireId, req.session.user.id, 'formateur', req.file.filename, req.file.originalname, req.file.size, req.file.mimetype]);
        res.redirect('/formateur/supports?stagiaire_id=' + stagiaireId + '&success=Fichier envoyé');
    } catch (error) {
        console.error('Erreur upload filemanager formateur:', error);
        res.redirect('/formateur/supports?stagiaire_id=' + stagiaireId + '&error=' + encodeURIComponent(error.message));
    }
});

module.exports = router;
