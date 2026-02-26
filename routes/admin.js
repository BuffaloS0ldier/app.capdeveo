const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const pool = require('../config/postgres');
const { isAuthenticated, isAdmin } = require('../middleware/auth');
const emailService = require('../services/emailService');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Configuration de multer pour conserver le nom et l'extension du fichier
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'uploads/');
    },
    filename: function (req, file, cb) {
        // Générer un nom unique avec timestamp + nom original
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        const nameWithoutExt = path.basename(file.originalname, ext);
        // Nettoyer le nom du fichier (remplacer espaces et caractères spéciaux)
        const cleanName = nameWithoutExt.replace(/[^a-zA-Z0-9]/g, '_');
        cb(null, cleanName + '-' + uniqueSuffix + ext);
    }
});

const upload = multer({ storage: storage });

router.use(isAuthenticated, isAdmin);

// Middleware pour compter les tickets ouverts/en_cours
router.use(async (req, res, next) => {
    try {
        const { data: tickets } = await db
            .from('tickets')
            .select('id')
            .in('statut', ['ouvert', 'en_cours']);

        res.locals.ticketsCount = tickets?.length || 0;
    } catch (error) {
        res.locals.ticketsCount = 0;
    }
    next();
});

/**
 * GET /admin/dashboard
 */
router.get('/dashboard', async (req, res) => {
    try {
        const { data: stagiaires } = await db
            .from('users')
            .select('*')
            .eq('role', 'stagiaire');

        const { data: formateurs } = await db
            .from('users')
            .select('*')
            .eq('role', 'formateur');

        const { data: formations } = await db
            .from('formations')
            .select('*');

        const { data: enCours } = await db
            .from('inscriptions')
            .select('*')
            .eq('statut', 'en_cours');

        res.render('admin/dashboard', {
            stats: {
                stagiaires: stagiaires?.length || 0,
                formateurs: formateurs?.length || 0,
                formations: formations?.length || 0,
                enCours: enCours?.length || 0
            }
        });
    } catch (error) {
        console.error('Erreur dashboard:', error);
        res.render('admin/dashboard', {
            stats: { stagiaires: 0, formateurs: 0, formations: 0, enCours: 0 }
        });
    }
});

/**
 * GET /admin/stagiaires
 */
router.get('/stagiaires', async (req, res) => {
    try {
        const { data: stagiaires, error } = await db
            .from('users')
            .select('*')
            .eq('role', 'stagiaire')
            .order('created_at', { ascending: false });

        // Récupérer les inscriptions et modèles de diplômes pour chaque stagiaire
        if (stagiaires && stagiaires.length > 0) {
            const pool = require('../config/postgres');

            for (let stagiaire of stagiaires) {
                // Récupérer les inscriptions
                const queryInscriptions = `
                    SELECT
                        i.id,
                        i.statut,
                        i.date_debut,
                        i.date_fin,
                        i.heures_effectuees,
                        i.heures_restantes,
                        i.nombre_jours,
                        i.jours_effectues,
                        f.id as formation_id,
                        f.nom as formation_nom,
                        f.type as formation_type,
                        f.duree_heures as formation_duree_heures,
                        u.nom as formateur_nom,
                        u.prenom as formateur_prenom
                    FROM inscriptions i
                    LEFT JOIN formations f ON i.formation_id = f.id
                    LEFT JOIN users u ON i.formateur_id = u.id
                    WHERE i.stagiaire_id = $1
                    ORDER BY i.created_at DESC
                `;

                const resultInscriptions = await pool.query(queryInscriptions, [stagiaire.id]);

                // Formater les données comme Supabase le faisait
                stagiaire.inscriptions = resultInscriptions.rows.map(row => ({
                    id: row.id,
                    statut: row.statut,
                    date_debut: row.date_debut,
                    date_fin: row.date_fin,
                    heures_effectuees: row.heures_effectuees,
                    heures_restantes: row.heures_restantes,
                    nombre_jours: row.nombre_jours,
                    jours_effectues: row.jours_effectues,
                    formation: {
                        id: row.formation_id,
                        nom: row.formation_nom,
                        type: row.formation_type,
                        duree_heures: row.formation_duree_heures
                    },
                    formateur: {
                        nom: row.formateur_nom,
                        prenom: row.formateur_prenom
                    }
                }));

                // Récupérer le modèle de diplôme du stagiaire
                const queryModele = `
                    SELECT id, fichier_url, nom_fichier, actif
                    FROM diplomes_modeles_stagiaires
                    WHERE stagiaire_id = $1 AND actif = true
                    LIMIT 1
                `;

                const resultModele = await pool.query(queryModele, [stagiaire.id]);
                stagiaire.diplome_modele = resultModele.rows[0] || null;
            }
        }

        res.render('admin/stagiaires', {
            stagiaires: stagiaires || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur:', error);
        res.render('admin/stagiaires', {
            stagiaires: [],
            error: 'Erreur lors du chargement des stagiaires'
        });
    }
});

/**
 * POST /admin/stagiaires
 */
router.post('/stagiaires', async (req, res) => {
    try {
        const { email, nom, prenom, telephone } = req.body;

        const tempPassword = Math.random().toString(36).slice(-10) + 'A1!';
        const hashedPassword = await bcrypt.hash(tempPassword, 10);

        const resetToken = emailService.generateResetToken();
        const resetTokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

        const { data: user, error } = await db
            .from('users')
            .insert([{
                email,
                password: hashedPassword,
                nom,
                prenom,
                telephone: telephone || null,
                role: 'stagiaire',
                is_active: true,
                reset_token: resetToken,
                reset_token_expires: resetTokenExpires.toISOString()
            }])
            .select()
            .single();

        if (error) throw error;

        await emailService.sendWelcomeEmail(user, tempPassword, resetToken);

        res.redirect('/admin/stagiaires?success=Stagiaire créé avec succès');
    } catch (error) {
        console.error('Erreur création stagiaire:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/stagiaires/:id/edit
 */
router.post('/stagiaires/:id/edit', async (req, res) => {
    try {
        const { id } = req.params;
        const { email, nom, prenom, telephone, is_active } = req.body;

        const { error } = await db
            .from('users')
            .update({
                email,
                nom,
                prenom,
                telephone: telephone || null,
                is_active: is_active === 'on',
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/stagiaires?success=Stagiaire modifié avec succès');
    } catch (error) {
        console.error('Erreur modification stagiaire:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/stagiaires/:id/delete
 */
router.post('/stagiaires/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;

        await db
            .from('inscriptions')
            .delete()
            .eq('stagiaire_id', id);

        const { error } = await db
            .from('users')
            .delete()
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/stagiaires?success=Stagiaire supprimé avec succès');
    } catch (error) {
        console.error('Erreur suppression stagiaire:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/stagiaires/:stagiaireId/inscriptions/:inscriptionId/delete
 */
router.post('/stagiaires/:stagiaireId/inscriptions/:inscriptionId/delete', async (req, res) => {
    try {
        const { inscriptionId } = req.params;

        const { error } = await db
            .from('inscriptions')
            .delete()
            .eq('id', inscriptionId);

        if (error) throw error;

        res.redirect('/admin/stagiaires?success=Formation retirée avec succès');
    } catch (error) {
        console.error('Erreur suppression inscription:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/stagiaires/:stagiaireId/diplome-modele
 * Upload d'un modèle de diplôme pour un stagiaire
 */
router.post('/stagiaires/:stagiaireId/diplome-modele', upload.single('fichier'), async (req, res) => {
    try {
        const { stagiaireId } = req.params;

        if (!req.file) {
            return res.redirect('/admin/stagiaires?error=' + encodeURIComponent('Veuillez sélectionner un fichier PDF'));
        }

        // Vérifier que le stagiaire existe
        const { data: stagiaire } = await db
            .from('users')
            .select('id')
            .eq('id', stagiaireId)
            .eq('role', 'stagiaire')
            .single();

        if (!stagiaire) {
            return res.redirect('/admin/stagiaires?error=' + encodeURIComponent('Stagiaire non trouvé'));
        }

        const fichierUrl = '/uploads/' + req.file.filename;

        // Vérifier si un modèle existe déjà pour ce stagiaire
        const checkQuery = 'SELECT id FROM diplomes_modeles_stagiaires WHERE stagiaire_id = $1';
        const checkResult = await pool.query(checkQuery, [stagiaireId]);

        if (checkResult.rows.length > 0) {
            // Mettre à jour le modèle existant
            const updateQuery = `
                UPDATE diplomes_modeles_stagiaires
                SET fichier_url = $1,
                    nom_fichier = $2,
                    actif = true,
                    updated_at = NOW()
                WHERE stagiaire_id = $3
            `;
            await pool.query(updateQuery, [fichierUrl, req.file.originalname, stagiaireId]);
        } else {
            // Créer un nouveau modèle
            const insertQuery = `
                INSERT INTO diplomes_modeles_stagiaires (stagiaire_id, fichier_url, nom_fichier, actif)
                VALUES ($1, $2, $3, true)
            `;
            await pool.query(insertQuery, [stagiaireId, fichierUrl, req.file.originalname]);
        }

        res.redirect('/admin/stagiaires?success=' + encodeURIComponent('Modèle de diplôme uploadé avec succès'));
    } catch (error) {
        console.error('Erreur upload modèle diplôme:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/stagiaires/:stagiaireId/diplome-modele/delete
 * Supprimer le modèle de diplôme d'un stagiaire
 */
router.post('/stagiaires/:stagiaireId/diplome-modele/delete', async (req, res) => {
    try {
        const { stagiaireId } = req.params;

        const deleteQuery = 'DELETE FROM diplomes_modeles_stagiaires WHERE stagiaire_id = $1';
        await pool.query(deleteQuery, [stagiaireId]);

        res.redirect('/admin/stagiaires?success=' + encodeURIComponent('Modèle de diplôme supprimé avec succès'));
    } catch (error) {
        console.error('Erreur suppression modèle diplôme:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/inscriptions/:inscriptionId/nombre-jours
 * Mettre à jour le nombre de jours d'une inscription
 */
router.post('/inscriptions/:inscriptionId/nombre-jours', async (req, res) => {
    try {
        const { inscriptionId } = req.params;
        const { nombre_jours } = req.body;

        if (!nombre_jours || nombre_jours < 1) {
            return res.status(400).json({
                success: false,
                error: 'Le nombre de jours doit être au moins 1'
            });
        }

        const { error } = await db
            .from('inscriptions')
            .update({
                nombre_jours: parseInt(nombre_jours),
                updated_at: new Date().toISOString()
            })
            .eq('id', inscriptionId);

        if (error) throw error;

        res.json({ success: true, message: 'Nombre de jours mis à jour avec succès' });
    } catch (error) {
        console.error('Erreur mise à jour nombre de jours:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

/**
 * GET /admin/formateurs
 */
router.get('/formateurs', async (req, res) => {
    try {
        const { data: formateurs, error } = await db
            .from('users')
            .select('*')
            .eq('role', 'formateur')
            .order('created_at', { ascending: false });

        res.render('admin/formateurs', {
            formateurs: formateurs || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur:', error);
        res.render('admin/formateurs', {
            formateurs: [],
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * POST /admin/formateurs
 */
router.post('/formateurs', async (req, res) => {
    try {
        const { email, nom, prenom, telephone, specialite } = req.body;

        const tempPassword = Math.random().toString(36).slice(-10) + 'A1!';
        const hashedPassword = await bcrypt.hash(tempPassword, 10);
        const resetToken = emailService.generateResetToken();
        const resetTokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

        const { data: user, error } = await db
            .from('users')
            .insert([{
                email,
                password: hashedPassword,
                nom,
                prenom,
                telephone: telephone || null,
                specialite: specialite || null,
                role: 'formateur',
                is_active: true,
                reset_token: resetToken,
                reset_token_expires: resetTokenExpires.toISOString()
            }])
            .select()
            .single();

        if (error) throw error;

        await emailService.sendWelcomeEmail(user, tempPassword, resetToken);

        res.redirect('/admin/formateurs?success=Formateur créé avec succès');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/admin/formateurs?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/formateurs/:id/edit
 */
router.post('/formateurs/:id/edit', async (req, res) => {
    try {
        const { id } = req.params;
        const { email, nom, prenom, telephone, specialite, is_active } = req.body;

        const { error } = await db
            .from('users')
            .update({
                email,
                nom,
                prenom,
                telephone: telephone || null,
                specialite: specialite || null,
                is_active: is_active === 'on',
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/formateurs?success=Formateur modifié avec succès');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/admin/formateurs?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/formateurs/:id/delete
 */
router.post('/formateurs/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;

        await db
            .from('inscriptions')
            .delete()
            .eq('formateur_id', id);

        const { error } = await db
            .from('users')
            .delete()
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/formateurs?success=Formateur supprimé avec succès');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/admin/formateurs?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/formations
 */
router.get('/formations', async (req, res) => {
    try {
        const { data: formations } = await db
            .from('formations')
            .select('*')
            .order('created_at', { ascending: false });

        res.render('admin/formations', {
            formations: formations || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur:', error);
        res.render('admin/formations', {
            formations: [],
            error: 'Erreur'
        });
    }
});

/**
 * POST /admin/formations
 */
router.post('/formations', async (req, res) => {
    try {
        const { nom, description, nombre_jours, heures_par_jour, duree_heures, type } = req.body;

        // Calculer la durée totale : nombre de jours × heures par jour
        const nombreJoursInt = parseInt(nombre_jours) || 1;
        const heuresParJourInt = parseInt(heures_par_jour) || 7;
        const dureeHeuresCalculee = nombreJoursInt * heuresParJourInt;

        const { error } = await db
            .from('formations')
            .insert([{
                nom,
                description: description || null,
                nombre_jours: nombreJoursInt,
                heures_par_jour: heuresParJourInt,
                duree_heures: dureeHeuresCalculee,
                type
            }]);

        if (error) throw error;

        res.redirect('/admin/formations?success=Formation créée avec succès');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/admin/formations?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/formations/:id/edit
 */
router.post('/formations/:id/edit', async (req, res) => {
    try {
        const { id } = req.params;
        const { nom, description, nombre_jours, heures_par_jour, duree_heures, type } = req.body;

        // Calculer la durée totale : nombre de jours × heures par jour
        const nombreJoursInt = parseInt(nombre_jours) || 1;
        const heuresParJourInt = parseInt(heures_par_jour) || 7;
        const dureeHeuresCalculee = nombreJoursInt * heuresParJourInt;

        const { error } = await db
            .from('formations')
            .update({
                nom,
                description: description || null,
                nombre_jours: nombreJoursInt,
                heures_par_jour: heuresParJourInt,
                duree_heures: dureeHeuresCalculee,
                type,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/formations?success=Formation modifiée avec succès');
    } catch (error) {
        console.error('Erreur modification formation:', error);
        res.redirect('/admin/formations?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/formations/:id/delete
 */
router.post('/formations/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;

        // Vérifier s'il y a des inscriptions liées
        const { data: inscriptions } = await db
            .from('inscriptions')
            .select('id')
            .eq('formation_id', id);

        if (inscriptions && inscriptions.length > 0) {
            return res.redirect('/admin/formations?error=' +
                encodeURIComponent('Impossible de supprimer cette formation car elle est utilisée dans des inscriptions'));
        }

        // Supprimer les supports liés
        await db
            .from('supports')
            .delete()
            .eq('formation_id', id);

        // Supprimer la formation
        const { error } = await db
            .from('formations')
            .delete()
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/formations?success=Formation supprimée avec succès');
    } catch (error) {
        console.error('Erreur suppression formation:', error);
        res.redirect('/admin/formations?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/assign
 */
router.get('/assign', async (req, res) => {
    try {
        const { data: stagiaires } = await db
            .from('users')
            .select('*')
            .eq('role', 'stagiaire')
            .eq('is_active', true);

        const { data: formations } = await db
            .from('formations')
            .select('*');

        const { data: formateurs } = await db
            .from('users')
            .select('*')
            .eq('role', 'formateur')
            .eq('is_active', true);

        res.render('admin/assign', {
            stagiaires: stagiaires || [],
            formations: formations || [],
            formateurs: formateurs || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur:', error);
        res.render('admin/assign', {
            stagiaires: [],
            formations: [],
            formateurs: [],
            error: 'Erreur'
        });
    }
});

/**
 * POST /admin/assign
 */
router.post('/assign', async (req, res) => {
    try {
        const {
            stagiaire_id,
            formation_id,
            formateur_id,
            date_debut,
            date_fin,
            nombre_jours,
            lien_meeting,
            notes,
            use_multiple_dates,
            dates_formation
        } = req.body;

        // Récupérer les informations complètes
        const { data: formation } = await db
            .from('formations')
            .select('*')
            .eq('id', formation_id)
            .single();

        const { data: stagiaire } = await db
            .from('users')
            .select('*')
            .eq('id', stagiaire_id)
            .single();

        const { data: formateur } = await db
            .from('users')
            .select('*')
            .eq('id', formateur_id)
            .single();

        const useMultipleDates = use_multiple_dates === 'true';

        // Créer l'inscription
        const inscriptionData = {
            stagiaire_id,
            formation_id,
            formateur_id,
            date_debut: useMultipleDates ? null : date_debut,
            date_fin: useMultipleDates ? null : (date_fin || null),
            heures_effectuees: 0,
            heures_restantes: formation.duree_heures,
            nombre_jours: parseInt(nombre_jours) || 1,
            jours_effectues: 0,
            statut: 'en_cours',
            lien_meeting: lien_meeting || null,
            notes: notes || null,
            use_multiple_dates: useMultipleDates
        };

        const { data: inscription, error } = await db
            .from('inscriptions')
            .insert([inscriptionData])
            .select()
            .single();

        if (error) throw error;

        // Si mode dates multiples, insérer les dates dans la table formation_dates
        if (useMultipleDates && dates_formation) {
            const datesArray = JSON.parse(dates_formation);
            const pool = require('../config/postgres');

            for (const dateInfo of datesArray) {
                // dateInfo peut être soit une string (ancien format) soit un objet {date, heure_debut, heure_fin, duree_heures}
                const dateFormation = typeof dateInfo === 'string' ? dateInfo : dateInfo.date;
                const heureDebut = typeof dateInfo === 'object' ? dateInfo.heure_debut : null;
                const heureFin = typeof dateInfo === 'object' ? dateInfo.heure_fin : null;
                const dureeHeures = typeof dateInfo === 'object' ? dateInfo.duree_heures : null;

                await pool.query(
                    'INSERT INTO formation_dates (inscription_id, date_formation, heure_debut, heure_fin, duree_heures, statut) VALUES ($1, $2, $3, $4, $5, $6)',
                    [inscription.id, dateFormation, heureDebut || null, heureFin || null, dureeHeures || null, 'planifie']
                );
            }
        }

        // Envoyer les emails de notification (en arrière-plan, sans bloquer)
        const datesArray = useMultipleDates && dates_formation ? JSON.parse(dates_formation) : null;
        const nombreJoursPlanifies = datesArray ? datesArray.length : 0;
        const nombreJoursTotal = parseInt(nombre_jours) || 0;

        emailService.sendFormationAssignmentEmailToStagiaire(
            stagiaire,
            formation,
            formateur,
            date_debut,
            date_fin,
            lien_meeting,
            notes,
            useMultipleDates,
            datesArray,
            nombreJoursPlanifies,
            nombreJoursTotal
        ).catch(err => console.error('Erreur email stagiaire:', err));

        emailService.sendFormationAssignmentEmailToFormateur(
            formateur,
            stagiaire,
            formation,
            date_debut,
            date_fin,
            lien_meeting,
            notes,
            useMultipleDates,
            datesArray,
            nombreJoursPlanifies,
            nombreJoursTotal
        ).catch(err => console.error('Erreur email formateur:', err));

        res.redirect('/admin/assign?success=Formation assignée avec succès');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/admin/assign?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/manage-dates/:inscription_id
 */
router.get('/manage-dates/:inscription_id', async (req, res) => {
    try {
        const { inscription_id } = req.params;

        // Récupérer l'inscription avec les informations complètes
        const inscriptionQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                row_to_json(s.*) as stagiaire,
                row_to_json(form.*) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            INNER JOIN users form ON i.formateur_id = form.id
            WHERE i.id = $1
        `;

        const inscriptionResult = await pool.query(inscriptionQuery, [inscription_id]);
        if (inscriptionResult.rows.length === 0) {
            return res.redirect('/admin/stagiaires?error=Inscription introuvable');
        }

        const inscription = inscriptionResult.rows[0];

        // Récupérer les dates existantes
        const datesQuery = `
            SELECT *
            FROM formation_dates
            WHERE inscription_id = $1
            ORDER BY date_formation ASC
        `;
        const datesResult = await pool.query(datesQuery, [inscription_id]);
        inscription.dates_formation = datesResult.rows;

        res.render('admin/manage-dates', {
            inscription: inscription,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur manage-dates:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/manage-dates/:inscription_id
 */
router.post('/manage-dates/:inscription_id', async (req, res) => {
    try {
        const { inscription_id } = req.params;
        const { dates_formation } = req.body;

        if (!dates_formation) {
            return res.redirect(`/admin/manage-dates/${inscription_id}?error=Aucune date sélectionnée`);
        }

        const datesArray = JSON.parse(dates_formation);

        // Insérer les nouvelles dates
        for (const dateInfo of datesArray) {
            // dateInfo peut être soit une string (ancien format) soit un objet {date, heure_debut, heure_fin, duree_heures}
            const dateFormation = typeof dateInfo === 'string' ? dateInfo : dateInfo.date;
            const heureDebut = typeof dateInfo === 'object' ? dateInfo.heure_debut : null;
            const heureFin = typeof dateInfo === 'object' ? dateInfo.heure_fin : null;
            const dureeHeures = typeof dateInfo === 'object' ? dateInfo.duree_heures : null;

            await pool.query(
                'INSERT INTO formation_dates (inscription_id, date_formation, heure_debut, heure_fin, duree_heures, statut) VALUES ($1, $2, $3, $4, $5, $6)',
                [inscription_id, dateFormation, heureDebut || null, heureFin || null, dureeHeures || null, 'planifie']
            );
        }

        // Mettre à jour le nombre de jours
        const countQuery = 'SELECT COUNT(*) as total FROM formation_dates WHERE inscription_id = $1';
        const countResult = await pool.query(countQuery, [inscription_id]);
        const totalDates = parseInt(countResult.rows[0].total);

        await pool.query(
            'UPDATE inscriptions SET nombre_jours = $1, use_multiple_dates = true WHERE id = $2',
            [totalDates, inscription_id]
        );

        res.redirect(`/admin/manage-dates/${inscription_id}?success=Dates ajoutées avec succès`);
    } catch (error) {
        console.error('Erreur ajout dates:', error);
        res.redirect(`/admin/manage-dates/${req.params.inscription_id}?error=` + encodeURIComponent(error.message));
    }
});

/**
 * DELETE /admin/manage-dates/:inscription_id/:date_id
 */
router.post('/delete-date/:date_id', async (req, res) => {
    try {
        const { date_id } = req.params;

        // Récupérer l'inscription_id avant de supprimer
        const dateQuery = 'SELECT inscription_id FROM formation_dates WHERE id = $1';
        const dateResult = await pool.query(dateQuery, [date_id]);

        if (dateResult.rows.length === 0) {
            return res.redirect('/admin/stagiaires?error=Date introuvable');
        }

        const inscription_id = dateResult.rows[0].inscription_id;

        // Supprimer la date
        await pool.query('DELETE FROM formation_dates WHERE id = $1', [date_id]);

        // Mettre à jour le nombre de jours
        const countQuery = 'SELECT COUNT(*) as total FROM formation_dates WHERE inscription_id = $1';
        const countResult = await pool.query(countQuery, [inscription_id]);
        const totalDates = parseInt(countResult.rows[0].total);

        await pool.query('UPDATE inscriptions SET nombre_jours = $1 WHERE id = $2', [totalDates, inscription_id]);

        res.redirect(`/admin/manage-dates/${inscription_id}?success=Date supprimée avec succès`);
    } catch (error) {
        console.error('Erreur suppression date:', error);
        res.redirect('/admin/stagiaires?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/supports
 */
router.get('/supports', async (req, res) => {
    try {
        // Récupérer toutes les ressources pédagogiques avec les informations de la formation et du créateur
        const ressourcesQuery = `
            SELECT
                r.*,
                f.nom as formation_nom,
                json_build_object('nom', f.nom) as formation,
                u.prenom as formateur_prenom,
                u.nom as formateur_nom,
                u.role as formateur_role
            FROM ressources_pedagogiques r
            INNER JOIN formations f ON r.formation_id = f.id
            INNER JOIN users u ON r.formateur_id = u.id
            ORDER BY r.created_at DESC
        `;

        const ressourcesResult = await pool.query(ressourcesQuery);
        const supports = ressourcesResult.rows;

        // Récupérer toutes les formations pour le formulaire
        const formationsResult = await pool.query('SELECT * FROM formations ORDER BY nom');
        const formations = formationsResult.rows;

        res.render('admin/supports', {
            supports: supports || [],
            formations: formations || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur supports admin:', error);
        res.render('admin/supports', {
            supports: [],
            formations: [],
            error: 'Erreur lors du chargement des supports'
        });
    }
});

/**
 * POST /admin/supports
 */
router.post('/supports', upload.single('fichier'), async (req, res) => {
    try {
        const { titre, description, formation_id, type, categorie, lien_externe, visible_stagiaires } = req.body;

        let fichierUrl = null;
        let tailleOctets = null;
        let typeRessource = type || 'document';
        let lienExterneUrl = null;

        // Si c'est un lien externe
        if (type === 'lien') {
            if (!lien_externe) {
                return res.redirect('/admin/supports?error=' + encodeURIComponent('Veuillez saisir une URL'));
            }
            lienExterneUrl = lien_externe;
            typeRessource = 'lien';
        } else {
            // C'est un fichier
            if (!req.file) {
                return res.redirect('/admin/supports?error=' + encodeURIComponent('Veuillez sélectionner un fichier'));
            }

            fichierUrl = '/uploads/' + req.file.filename;
            tailleOctets = req.file.size;

            // Déterminer le type de fichier
            const ext = path.extname(req.file.originalname).toLowerCase();
            if (['.pdf'].includes(ext)) typeRessource = 'pdf';
            else if (['.jpg', '.jpeg', '.png', '.gif'].includes(ext)) typeRessource = 'image';
            else if (['.mp4', '.avi', '.mov'].includes(ext)) typeRessource = 'video';
        }

        // Récupérer les informations de la formation
        const formationResult = await pool.query(
            'SELECT * FROM formations WHERE id = $1',
            [formation_id]
        );
        const formation = formationResult.rows[0];

        // Créer la ressource pédagogique
        const insertQuery = `
            INSERT INTO ressources_pedagogiques (
                formation_id,
                formateur_id,
                titre,
                description,
                type,
                fichier_url,
                lien_externe,
                taille_octets,
                categorie,
                visible_stagiaires
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING *
        `;

        const supportResult = await pool.query(insertQuery, [
            formation_id,
            req.session.user.id,
            titre,
            description || null,
            typeRessource,
            fichierUrl,
            lienExterneUrl,
            tailleOctets,
            categorie || null,
            visible_stagiaires === 'true'
        ]);

        const supportData = supportResult.rows[0];

        // Récupérer tous les stagiaires inscrits à cette formation
        const { data: inscriptions } = await db
            .from('inscriptions')
            .select(`
                stagiaire_id,
                formateur_id,
                stagiaire:users!inscriptions_stagiaire_id_fkey(id, email, prenom, nom),
                formateur:users!inscriptions_formateur_id_fkey(id, email, prenom, nom)
            `)
            .eq('formation_id', formation_id);

        // Préparer le support pour l'email
        const support = {
            titre: supportData.titre,
            description: supportData.description,
            type: supportData.type
        };

        // Envoyer les notifications aux stagiaires (en arrière-plan)
        const stagiaireEmails = new Set();
        const formateurEmails = new Set();

        if (inscriptions && inscriptions.length > 0) {
            inscriptions.forEach(inscription => {
                // Collecter les stagiaires uniques
                if (inscription.stagiaire && !stagiaireEmails.has(inscription.stagiaire.email)) {
                    stagiaireEmails.add(inscription.stagiaire.email);
                    emailService.sendNewSupportNotificationToStagiaire(
                        inscription.stagiaire,
                        support,
                        formation
                    ).catch(err => console.error('Erreur email stagiaire:', err));
                }

                // Collecter les formateurs uniques
                if (inscription.formateur && !formateurEmails.has(inscription.formateur.email)) {
                    formateurEmails.add(inscription.formateur.email);
                    emailService.sendNewSupportNotificationToFormateur(
                        inscription.formateur,
                        support,
                        formation,
                        inscriptions.length
                    ).catch(err => console.error('Erreur email formateur:', err));
                }
            });

            console.log(`📧 Notifications envoyées : ${stagiaireEmails.size} stagiaires, ${formateurEmails.size} formateurs`);
        }

        res.redirect('/admin/supports?success=Support ajouté avec succès');
    } catch (error) {
        console.error('Erreur:', error);
        res.redirect('/admin/supports?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/supports/:id/download
 */
router.get('/supports/:id/download', async (req, res) => {
    try {
        const { id } = req.params;

        const result = await pool.query(
            'SELECT fichier_url, lien_externe, titre, type FROM ressources_pedagogiques WHERE id = $1',
            [id]
        );

        const ressource = result.rows[0];

        if (!ressource) {
            return res.status(404).send('Support non trouvé');
        }

        // Si c'est un lien externe, rediriger
        if (ressource.type === 'lien' && ressource.lien_externe) {
            return res.redirect(ressource.lien_externe);
        }

        const filePath = path.join(__dirname, '..', ressource.fichier_url);
        const downloadName = path.basename(ressource.fichier_url);

        res.download(filePath, downloadName, (err) => {
            if (err) {
                console.error('Erreur téléchargement:', err);
                res.status(500).send('Erreur lors du téléchargement');
            }
        });
    } catch (error) {
        console.error('Erreur téléchargement support:', error);
        res.status(500).send('Erreur serveur');
    }
});

/**
 * PUT /admin/supports/:id
 * Modifier une ressource
 */
router.put('/supports/:id', upload.single('fichier'), async (req, res) => {
    try {
        const { id } = req.params;
        const { titre, description, categorie, visible_stagiaires, type, lien_externe } = req.body;

        // Vérifier que la ressource existe
        const checkQuery = await pool.query(
            'SELECT * FROM ressources_pedagogiques WHERE id = $1',
            [id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Ressource non trouvée' });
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
 * POST /admin/supports/:id/delete
 */
router.post('/supports/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;

        // Récupérer la ressource pour supprimer le fichier physique
        const ressourceQuery = await pool.query(
            'SELECT * FROM ressources_pedagogiques WHERE id = $1',
            [id]
        );

        if (ressourceQuery.rows.length > 0) {
            const ressource = ressourceQuery.rows[0];

            // Supprimer le fichier physique si c'est un fichier uploadé
            if (ressource.fichier_url && !ressource.fichier_url.startsWith('http')) {
                const filePath = path.join(__dirname, '..', ressource.fichier_url);
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            }
        }

        await pool.query('DELETE FROM ressources_pedagogiques WHERE id = $1', [id]);

        res.redirect('/admin/supports?success=Support supprimé');
    } catch (error) {
        console.error('Erreur suppression support:', error);
        res.redirect('/admin/supports?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/tickets
 */
router.get('/tickets', async (req, res) => {
    try {
        // Récupérer tous les tickets avec les informations du stagiaire
        const ticketsQuery = `
            SELECT
                t.*,
                json_build_object('nom', u.nom, 'prenom', u.prenom, 'email', u.email) as stagiaire
            FROM tickets t
            INNER JOIN users u ON t.stagiaire_id = u.id
            ORDER BY t.updated_at DESC
        `;

        const ticketsResult = await pool.query(ticketsQuery);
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

                // Marquer comme lu par l'admin
                if (ticket.unread_admin) {
                    await pool.query(
                        'UPDATE tickets SET unread_admin = false WHERE id = $1',
                        [ticket.id]
                    );
                }
            }
        }

        res.render('admin/tickets', {
            tickets: tickets || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur tickets admin:', error);
        res.render('admin/tickets', {
            tickets: [],
            error: 'Erreur lors du chargement des tickets'
        });
    }
});

/**
 * POST /admin/tickets/:id/message
 */
router.post('/tickets/:id/message', async (req, res) => {
    try {
        const { id } = req.params;
        const { message, statut } = req.body;

        // Récupérer les informations du ticket et du stagiaire
        const ticketQuery = `
            SELECT
                t.*,
                json_build_object('nom', u.nom, 'prenom', u.prenom, 'email', u.email) as stagiaire
            FROM tickets t
            INNER JOIN users u ON t.stagiaire_id = u.id
            WHERE t.id = $1
        `;

        const ticketResult = await pool.query(ticketQuery, [id]);
        const ticket = ticketResult.rows[0];

        if (!ticket) {
            return res.redirect('/admin/tickets?error=Ticket non trouvé');
        }

        // Ajouter le message si fourni
        if (message && message.trim()) {
            await pool.query(
                'INSERT INTO tickets_messages (ticket_id, auteur_id, message) VALUES ($1, $2, $3)',
                [id, req.session.user.id, message.trim()]
            );

            // Envoyer un email de notification au stagiaire
            try {
                await emailService.sendTicketResponseEmail(
                    ticket.stagiaire.email,
                    ticket.stagiaire.prenom,
                    ticket.sujet,
                    message.trim()
                );
            } catch (emailError) {
                console.error('Erreur envoi email:', emailError);
                // On continue même si l'email échoue
            }
        }

        // Mettre à jour le statut et marquer comme non lu pour le stagiaire
        await pool.query(
            `UPDATE tickets SET
                statut = $1,
                unread_stagiaire = $2,
                unread_admin = false,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $3`,
            [
                statut || ticket.statut,
                message && message.trim() ? true : ticket.unread_stagiaire,
                id
            ]
        );

        res.redirect('/admin/tickets?success=Réponse envoyée avec succès');
    } catch (error) {
        console.error('Erreur réponse ticket:', error);
        res.redirect('/admin/tickets?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/tickets/:id/delete
 */
router.post('/tickets/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;

        await pool.query('DELETE FROM tickets WHERE id = $1', [id]);

        res.redirect('/admin/tickets?success=Ticket supprimé');
    } catch (error) {
        console.error('Erreur suppression ticket:', error);
        res.redirect('/admin/tickets?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/diplomes
 */
router.get('/diplomes', async (req, res) => {
    try {
        // Récupérer tous les diplômes avec les informations associées
        const { data: diplomes, error } = await db
            .from('diplomes')
            .select('*')
            .order('date_delivrance', { ascending: false });

        if (error) throw error;

        // Enrichir les données avec les informations des stagiaires, formations
        if (diplomes && diplomes.length > 0) {
            for (let diplome of diplomes) {
                // Récupérer les infos du stagiaire
                const { data: stagiaire } = await db
                    .from('users')
                    .select('nom, prenom, email')
                    .eq('id', diplome.stagiaire_id)
                    .single();

                diplome.stagiaire = stagiaire;

                // Récupérer les infos de la formation
                const { data: formation } = await db
                    .from('formations')
                    .select('nom, duree_heures')
                    .eq('id', diplome.formation_id)
                    .single();

                diplome.formation = formation;

                // Récupérer les infos de l'inscription
                const { data: inscription } = await db
                    .from('inscriptions')
                    .select('date_debut, date_fin, heures_effectuees')
                    .eq('id', diplome.inscription_id)
                    .single();

                diplome.inscription = inscription;
            }
        }

        // Récupérer les inscriptions terminées sans diplôme
        const { data: inscriptionsTerminees } = await db
            .from('inscriptions')
            .select('*')
            .eq('statut', 'terminee')
            .order('date_fin', { ascending: false });

        // Filtrer celles qui n'ont pas de diplôme
        const inscriptionsSansDiplome = [];
        if (inscriptionsTerminees && inscriptionsTerminees.length > 0) {
            for (let inscription of inscriptionsTerminees) {
                // Vérifier si un diplôme existe pour cette inscription
                const { data: diplomeExistant } = await db
                    .from('diplomes')
                    .select('id')
                    .eq('inscription_id', inscription.id)
                    .single();

                if (!diplomeExistant) {
                    // Enrichir avec les infos du stagiaire et de la formation
                    const { data: stagiaire } = await db
                        .from('users')
                        .select('nom, prenom, email')
                        .eq('id', inscription.stagiaire_id)
                        .single();

                    const { data: formation } = await db
                        .from('formations')
                        .select('nom, duree_heures')
                        .eq('id', inscription.formation_id)
                        .single();

                    inscription.stagiaire = stagiaire;
                    inscription.formation = formation;

                    inscriptionsSansDiplome.push(inscription);
                }
            }
        }

        res.render('admin/diplomes', {
            diplomes: diplomes || [],
            inscriptionsSansDiplome: inscriptionsSansDiplome
        });
    } catch (error) {
        console.error('Erreur diplomes:', error);
        res.render('admin/diplomes', {
            diplomes: [],
            inscriptionsSansDiplome: []
        });
    }
});

/**
 * POST /admin/diplomes/:inscriptionId/create
 */
router.post('/diplomes/:inscriptionId/create', async (req, res) => {
    try {
        const { inscriptionId } = req.params;
        const { note_finale, mentions } = req.body;

        // Récupérer l'inscription
        const { data: inscription, error: inscriptionError } = await db
            .from('inscriptions')
            .select('*')
            .eq('id', inscriptionId)
            .single();

        if (inscriptionError) throw inscriptionError;

        // Vérifier que l'inscription est bien terminée
        if (inscription.statut !== 'terminee') {
            return res.redirect('/admin/diplomes?error=' +
                encodeURIComponent('Cette inscription n\'est pas terminée'));
        }

        // Vérifier qu'un diplôme n'existe pas déjà
        const { data: diplomeExistant } = await db
            .from('diplomes')
            .select('id')
            .eq('inscription_id', inscriptionId)
            .single();

        if (diplomeExistant) {
            return res.redirect('/admin/diplomes?error=' +
                encodeURIComponent('Un diplôme existe déjà pour cette inscription'));
        }

        // Générer un numéro de diplôme unique
        const annee = new Date().getFullYear();
        const mois = String(new Date().getMonth() + 1).padStart(2, '0');
        const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
        const numeroDiplome = `DIP-${annee}${mois}-${random}`;

        // Récupérer le modèle de diplôme
        // Priorité 1: Modèle personnalisé du stagiaire
        // Priorité 2: Modèle de la formation
        let fichierUrl = null;

        const queryModeleStagiaire = `
            SELECT fichier_url
            FROM diplomes_modeles_stagiaires
            WHERE stagiaire_id = $1 AND actif = true
            LIMIT 1
        `;
        const resultModeleStagiaire = await pool.query(queryModeleStagiaire, [inscription.stagiaire_id]);

        if (resultModeleStagiaire.rows.length > 0) {
            // Utiliser le modèle du stagiaire
            fichierUrl = resultModeleStagiaire.rows[0].fichier_url;
        } else {
            // Utiliser le modèle de la formation
            const queryModeleFormation = `
                SELECT fichier_url
                FROM diplomes_modeles
                WHERE formation_id = $1 AND actif = true
                LIMIT 1
            `;
            const resultModeleFormation = await pool.query(queryModeleFormation, [inscription.formation_id]);

            if (resultModeleFormation.rows.length > 0) {
                fichierUrl = resultModeleFormation.rows[0].fichier_url;
            }
        }

        // Créer le diplôme
        const { error } = await db
            .from('diplomes')
            .insert([{
                inscription_id: inscriptionId,
                stagiaire_id: inscription.stagiaire_id,
                formation_id: inscription.formation_id,
                numero_diplome: numeroDiplome,
                date_delivrance: new Date().toISOString().split('T')[0],
                date_fin_formation: inscription.date_fin,
                note_finale: note_finale ? parseFloat(note_finale) : null,
                mentions: mentions || null,
                fichier_url: fichierUrl
            }]);

        if (error) throw error;

        // Envoyer un email au stagiaire
        try {
            const { data: stagiaire } = await db
                .from('users')
                .select('email, prenom, nom')
                .eq('id', inscription.stagiaire_id)
                .single();

            const { data: formation } = await db
                .from('formations')
                .select('nom')
                .eq('id', inscription.formation_id)
                .single();

            // Note: vous devrez ajouter cette fonction dans emailService.js
            // await emailService.sendDiplomeEmail(stagiaire.email, stagiaire.prenom, formation.nom, numeroDiplome);
        } catch (emailError) {
            console.error('Erreur envoi email diplôme:', emailError);
        }

        res.redirect('/admin/diplomes?success=Diplôme créé avec succès');
    } catch (error) {
        console.error('Erreur création diplôme:', error);
        res.redirect('/admin/diplomes?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/diplomes/:id/edit
 */
router.post('/diplomes/:id/edit', async (req, res) => {
    try {
        const { id } = req.params;
        const { note_finale, mentions, date_delivrance } = req.body;

        const { error } = await db
            .from('diplomes')
            .update({
                note_finale: note_finale ? parseFloat(note_finale) : null,
                mentions: mentions || null,
                date_delivrance: date_delivrance,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/diplomes?success=Diplôme modifié avec succès');
    } catch (error) {
        console.error('Erreur modification diplôme:', error);
        res.redirect('/admin/diplomes?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/diplomes/:id/delete
 */
router.post('/diplomes/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;

        const { error } = await db
            .from('diplomes')
            .delete()
            .eq('id', id);

        if (error) throw error;

        res.redirect('/admin/diplomes?success=Diplôme supprimé avec succès');
    } catch (error) {
        console.error('Erreur suppression diplôme:', error);
        res.redirect('/admin/diplomes?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/diplomes/:id/send-email
 * Envoyer le diplome par email au stagiaire
 */
router.post('/diplomes/:id/send-email', async (req, res) => {
    try {
        const { id } = req.params;

        const result = await pool.query(
            `SELECT d.numero_diplome, d.formation_id, d.stagiaire_id,
                    u.email, u.prenom, u.nom,
                    f.nom AS formation_nom
             FROM diplomes d
             JOIN users u ON u.id = d.stagiaire_id
             JOIN formations f ON f.id = d.formation_id
             WHERE d.id = $1`,
            [id]
        );

        if (result.rows.length === 0) {
            return res.redirect('/admin/diplomes?error=' + encodeURIComponent('Diplome introuvable'));
        }

        const diplome = result.rows[0];
        const emailResult = await emailService.sendDiplomeEmail(
            diplome.email,
            diplome.prenom,
            diplome.nom,
            diplome.formation_nom,
            diplome.numero_diplome
        );

        if (!emailResult.success) {
            return res.redirect('/admin/diplomes?error=' + encodeURIComponent('Erreur envoi email: ' + emailResult.error));
        }

        res.redirect('/admin/diplomes?success=' + encodeURIComponent(`Email envoye a ${diplome.prenom} ${diplome.nom}`));
    } catch (error) {
        console.error('Erreur envoi email diplome:', error);
        res.redirect('/admin/diplomes?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/diplomes-modeles
 * Page de gestion des modèles de diplômes par formation
 */
router.get('/diplomes-modeles', async (req, res) => {
    try {
        // Récupérer tous les modèles avec les informations de formation
        const modelesQuery = `
            SELECT
                dm.*,
                json_build_object('id', f.id, 'nom', f.nom) as formation
            FROM diplomes_modeles dm
            INNER JOIN formations f ON dm.formation_id = f.id
            ORDER BY f.nom, dm.created_at DESC
        `;

        const modelesResult = await pool.query(modelesQuery);
        const modeles = modelesResult.rows;

        // Récupérer toutes les formations
        const formationsResult = await pool.query('SELECT id, nom FROM formations ORDER BY nom');
        const formations = formationsResult.rows;

        res.render('admin/diplomes-modeles', {
            modeles: modeles || [],
            formations: formations || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur diplomes-modeles:', error);
        res.render('admin/diplomes-modeles', {
            modeles: [],
            formations: [],
            error: 'Erreur lors du chargement des modèles'
        });
    }
});

/**
 * POST /admin/diplomes-modeles
 * Upload d'un modèle de diplôme
 */
router.post('/diplomes-modeles', upload.single('fichier'), async (req, res) => {
    try {
        const { formation_id } = req.body;

        if (!req.file) {
            return res.redirect('/admin/diplomes-modeles?error=' + encodeURIComponent('Veuillez sélectionner un fichier PDF'));
        }

        // Vérifier que c'est un PDF
        if (req.file.mimetype !== 'application/pdf') {
            return res.redirect('/admin/diplomes-modeles?error=' + encodeURIComponent('Seuls les fichiers PDF sont acceptés'));
        }

        const fichierUrl = `/uploads/${req.file.filename}`;
        const nomFichier = req.file.originalname;

        // Désactiver les anciens modèles de cette formation
        await pool.query(
            'UPDATE diplomes_modeles SET actif = false WHERE formation_id = $1',
            [formation_id]
        );

        // Insérer le nouveau modèle
        await pool.query(
            `INSERT INTO diplomes_modeles (formation_id, nom_fichier, fichier_url, actif)
             VALUES ($1, $2, $3, true)`,
            [formation_id, nomFichier, fichierUrl]
        );

        res.redirect('/admin/diplomes-modeles?success=Modèle de diplôme ajouté avec succès');
    } catch (error) {
        console.error('Erreur upload modèle:', error);
        res.redirect('/admin/diplomes-modeles?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/diplomes-modeles/:id/delete
 * Supprimer un modèle de diplôme
 */
router.post('/diplomes-modeles/:id/delete', async (req, res) => {
    try {
        const { id } = req.params;

        await pool.query('DELETE FROM diplomes_modeles WHERE id = $1', [id]);

        res.redirect('/admin/diplomes-modeles?success=Modèle supprimé');
    } catch (error) {
        console.error('Erreur suppression modèle:', error);
        res.redirect('/admin/diplomes-modeles?error=' + encodeURIComponent(error.message));
    }
});

/**
 * GET /admin/logs
 * Afficher les logs d'activité
 */
router.get('/logs', async (req, res) => {
    try {
        const { dateDebut, dateFin, role, userId } = req.query;

        // Construire la requête SQL avec filtres
        let query = `
            SELECT l.*, u.prenom, u.nom, u.email
            FROM logs l
            JOIN users u ON l.user_id = u.id
            WHERE 1=1
        `;
        const params = [];
        let paramIndex = 1;

        if (dateDebut && dateDebut !== 'undefined' && dateDebut.trim() !== '') {
            query += ` AND l.created_at >= $${paramIndex}`;
            params.push(dateDebut + ' 00:00:00');
            paramIndex++;
        }

        if (dateFin && dateFin !== 'undefined' && dateFin.trim() !== '') {
            query += ` AND l.created_at <= $${paramIndex}`;
            params.push(dateFin + ' 23:59:59');
            paramIndex++;
        }

        if (role && role !== 'tous' && role !== 'undefined') {
            query += ` AND l.user_role = $${paramIndex}`;
            params.push(role);
            paramIndex++;
        }

        if (userId && userId !== 'undefined' && userId.trim() !== '') {
            query += ` AND l.user_id = $${paramIndex}`;
            params.push(userId);
            paramIndex++;
        }

        query += ' ORDER BY l.created_at DESC LIMIT 1000';

        const { rows: logs } = await pool.query(query, params);

        // Récupérer la liste des utilisateurs pour le filtre
        const { data: users } = await db
            .from('users')
            .select('id, prenom, nom, role')
            .in('role', ['formateur', 'stagiaire'])
            .order('prenom', { ascending: true });

        res.render('admin/logs', {
            logs,
            users: users || [],
            filters: { dateDebut, dateFin, role, userId }
        });
    } catch (error) {
        console.error('Erreur récupération logs:', error);
        res.render('admin/logs', {
            logs: [],
            users: [],
            filters: {},
            error: 'Erreur lors de la récupération des logs'
        });
    }
});

/**
 * GET /admin/logs/download
 * Télécharger les logs en PDF
 */
router.get('/logs/download', async (req, res) => {
    try {
        const { dateDebut, dateFin, role, userId } = req.query;

        // Construire la requête SQL avec les mêmes filtres
        let query = `
            SELECT l.*, u.prenom, u.nom, u.email
            FROM logs l
            JOIN users u ON l.user_id = u.id
            WHERE 1=1
        `;
        const params = [];
        let paramIndex = 1;

        if (dateDebut && dateDebut !== 'undefined' && dateDebut.trim() !== '') {
            query += ` AND l.created_at >= $${paramIndex}`;
            params.push(dateDebut + ' 00:00:00');
            paramIndex++;
        }

        if (dateFin && dateFin !== 'undefined' && dateFin.trim() !== '') {
            query += ` AND l.created_at <= $${paramIndex}`;
            params.push(dateFin + ' 23:59:59');
            paramIndex++;
        }

        if (role && role !== 'tous' && role !== 'undefined') {
            query += ` AND l.user_role = $${paramIndex}`;
            params.push(role);
            paramIndex++;
        }

        if (userId && userId !== 'undefined' && userId.trim() !== '') {
            query += ` AND l.user_id = $${paramIndex}`;
            params.push(userId);
            paramIndex++;
        }

        query += ' ORDER BY l.created_at DESC LIMIT 5000';

        const { rows: logs } = await pool.query(query, params);

        // Générer le PDF
        const PDFDocument = require('pdfkit');
        const doc = new PDFDocument({ margin: 50 });

        // Définir les headers pour le téléchargement
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=logs_${Date.now()}.pdf`);

        // Pipe le PDF vers la réponse
        doc.pipe(res);

        // Ajouter le contenu au PDF
        doc.fontSize(20).text('Logs d\'activité - Capdeveo', { align: 'center' });
        doc.moveDown();

        // Informations sur les filtres
        doc.fontSize(12);
        if (dateDebut || dateFin) {
            doc.text(`Période: ${dateDebut || 'Début'} - ${dateFin || 'Fin'}`);
        }
        if (role && role !== 'tous') {
            doc.text(`Rôle: ${role}`);
        }
        doc.text(`Total: ${logs.length} entrées`);
        doc.moveDown(2);

        // Tableau des logs
        doc.fontSize(10);
        logs.forEach((log, index) => {
            // Vérifier s'il faut ajouter une nouvelle page
            if (doc.y > 700) {
                doc.addPage();
            }

            const date = new Date(log.created_at).toLocaleString('fr-FR');

            doc.font('Helvetica-Bold')
                .text(`${index + 1}. ${log.action}`, { continued: false });

            doc.font('Helvetica')
                .text(`   Date: ${date}`)
                .text(`   Utilisateur: ${log.prenom} ${log.nom} (${log.user_role})`)
                .text(`   Email: ${log.email}`);

            if (log.ip_address) {
                doc.text(`   IP: ${log.ip_address}`);
            }

            if (log.details) {
                try {
                    const details = JSON.parse(log.details);
                    doc.text(`   Route: ${details.method || ''} ${details.path || ''}`);

                    // Afficher les détails du fichier uploadé
                    if (details.file) {
                        doc.text(`   Fichier: ${details.file.name}`);
                        doc.text(`   Taille: ${details.file.size}`);
                        doc.text(`   Type MIME: ${details.file.mimetype}`);
                    }

                    // Afficher les détails du support
                    if (details.titre_support) {
                        doc.text(`   Titre: ${details.titre_support}`);
                    }
                    if (details.type_support) {
                        doc.text(`   Type: ${details.type_support}`);
                    }
                    if (details.lien_externe) {
                        doc.text(`   Lien: ${details.lien_externe}`);
                    }
                    if (details.categorie) {
                        doc.text(`   Catégorie: ${details.categorie}`);
                    }
                    if (details.visible_stagiaires) {
                        doc.text(`   Visible stagiaires: ${details.visible_stagiaires}`);
                    }

                    // Afficher les détails du ticket
                    if (details.sujet_ticket) {
                        doc.text(`   Sujet: ${details.sujet_ticket}`);
                    }
                    if (details.priorite) {
                        doc.text(`   Priorité: ${details.priorite}`);
                    }
                    if (details.statut) {
                        doc.text(`   Statut: ${details.statut}`);
                    }
                    if (details.message) {
                        doc.text(`   Message: ${details.message.substring(0, 100)}${details.message.length > 100 ? '...' : ''}`);
                    }

                    // Afficher les erreurs
                    if (details.error_message) {
                        doc.fillColor('red')
                            .text(`   ERREUR: ${details.error_message}`)
                            .fillColor('black');
                        if (details.error_name) {
                            doc.text(`   Type d'erreur: ${details.error_name}`);
                        }
                    }
                } catch (e) {
                    // Ignorer si le JSON n'est pas valide
                }
            }

            doc.moveDown(0.5);
        });

        // Finaliser le PDF
        doc.end();
    } catch (error) {
        console.error('Erreur génération PDF:', error);
        res.status(500).send('Erreur lors de la génération du PDF');
    }
});

/**
 * GET /admin/presence
 * Dashboard présence - Vue globale des signatures
 */
router.get('/presence', async (req, res) => {
    try {
        const dateFilter = req.query.date || new Date().toISOString().split('T')[0];
        const formationFilter = req.query.formation || '';

        // Récupérer toutes les inscriptions en cours
        let inscriptionsQuery = `
            SELECT
                i.*,
                row_to_json(f.*) as formation,
                json_build_object('id', s.id, 'nom', s.nom, 'prenom', s.prenom, 'email', s.email) as stagiaire,
                json_build_object('id', u.id, 'nom', u.nom, 'prenom', u.prenom) as formateur
            FROM inscriptions i
            INNER JOIN formations f ON i.formation_id = f.id
            INNER JOIN users s ON i.stagiaire_id = s.id
            INNER JOIN users u ON i.formateur_id = u.id
            WHERE i.statut = 'en_cours'
        `;
        const params = [];
        let paramIdx = 1;

        if (formationFilter) {
            inscriptionsQuery += ` AND i.formation_id = $${paramIdx}`;
            params.push(formationFilter);
            paramIdx++;
        }

        inscriptionsQuery += ' ORDER BY f.nom ASC, s.nom ASC';
        const inscriptionsResult = await pool.query(inscriptionsQuery, params);
        const inscriptions = inscriptionsResult.rows || [];

        // Récupérer toutes les signatures pour la date sélectionnée
        const sigQuery = `
            SELECT sp.*, u.nom as user_nom, u.prenom as user_prenom, u.role as user_role_actual
            FROM signatures_presence sp
            INNER JOIN users u ON sp.user_id = u.id
            WHERE sp.date_presence = $1
        `;
        const sigResult = await pool.query(sigQuery, [dateFilter]);
        const allSignatures = sigResult.rows || [];

        // Mapper par inscription_id > user_id > type
        const signaturesMap = {};
        allSignatures.forEach(sig => {
            if (!signaturesMap[sig.inscription_id]) signaturesMap[sig.inscription_id] = {};
            if (!signaturesMap[sig.inscription_id][sig.user_id]) signaturesMap[sig.inscription_id][sig.user_id] = {};
            signaturesMap[sig.inscription_id][sig.user_id][sig.type_signature] = sig;
        });

        // Grouper par formation
        const formationsMap = {};
        inscriptions.forEach(insc => {
            const fId = insc.formation_id;
            if (!formationsMap[fId]) {
                formationsMap[fId] = {
                    formation: insc.formation,
                    formateur: insc.formateur,
                    inscriptions: []
                };
            }
            formationsMap[fId].inscriptions.push(insc);
        });
        const formations = Object.values(formationsMap);

        // Stats globales
        let totalStagiaires = 0;
        let totalSignatures = 0;
        let totalFormateurSigned = 0;
        let totalFormations = formations.length;

        formations.forEach(group => {
            totalStagiaires += group.inscriptions.length;
            const refId = group.inscriptions[0].id;
            const formateurId = group.formateur.id;
            const fSigs = signaturesMap[refId] && signaturesMap[refId][formateurId];
            if (fSigs && fSigs.journee) totalFormateurSigned++;

            group.inscriptions.forEach(insc => {
                const sSigs = signaturesMap[insc.id] && signaturesMap[insc.id][insc.stagiaire.id];
                if (sSigs && sSigs.journee) totalSignatures++;
            });
        });

        // Liste des formations pour le filtre
        const formationsListResult = await pool.query(
            "SELECT DISTINCT f.id, f.nom FROM formations f INNER JOIN inscriptions i ON f.id = i.formation_id WHERE i.statut = 'en_cours' ORDER BY f.nom"
        );

        res.render('admin/presence', {
            formations,
            signaturesMap,
            dateFilter,
            formationFilter,
            formationsList: formationsListResult.rows || [],
            stats: {
                totalStagiaires,
                totalSignatures,
                totalFormateurSigned,
                totalFormations
            },
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur presence admin:', error);
        res.render('admin/presence', {
            formations: [],
            signaturesMap: {},
            dateFilter: new Date().toISOString().split('T')[0],
            formationFilter: '',
            formationsList: [],
            stats: { totalStagiaires: 0, totalArrivee: 0, totalDepart: 0, totalFormateurSigned: 0, totalFormations: 0 },
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * ========================================
 * QUALIOPI - ENTRETIENS (NC #2)
 * ========================================
 */

/**
 * GET /admin/entretiens
 * Liste tous les comptes-rendus d'entretien
 */
router.get('/entretiens', async (req, res) => {
    try {
        const statutFilter = req.query.statut || '';

        let query = `
            SELECT
                cre.*,
                json_build_object('nom', s.nom, 'prenom', s.prenom, 'email', s.email) as stagiaire,
                json_build_object('nom', f.nom, 'prenom', f.prenom) as formateur,
                json_build_object('nom', fo.nom, 'type', fo.type) as formation
            FROM comptes_rendus_entretien cre
            INNER JOIN users s ON cre.stagiaire_id = s.id
            INNER JOIN users f ON cre.formateur_id = f.id
            INNER JOIN inscriptions i ON cre.inscription_id = i.id
            INNER JOIN formations fo ON i.formation_id = fo.id
        `;

        const params = [];
        if (statutFilter) {
            query += ' WHERE cre.statut = $1';
            params.push(statutFilter);
        }

        query += ' ORDER BY cre.created_at DESC';

        const result = await pool.query(query, params);

        res.render('admin/entretiens', {
            entretiens: result.rows || [],
            statutFilter,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur entretiens admin:', error);
        res.render('admin/entretiens', {
            entretiens: [],
            statutFilter: '',
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * ========================================
 * QUALIOPI - SATISFACTION FORMATEURS (NC #10)
 * ========================================
 */

/**
 * GET /admin/satisfaction-formateurs
 * Résultats et stats agrégées de satisfaction
 */
router.get('/satisfaction-formateurs', async (req, res) => {
    try {
        // Récupérer toutes les réponses
        const query = `
            SELECT
                sf.*,
                json_build_object('nom', f.nom, 'prenom', f.prenom) as formateur,
                json_build_object('nom', fo.nom, 'type', fo.type) as formation
            FROM satisfaction_formateurs sf
            INNER JOIN users f ON sf.formateur_id = f.id
            INNER JOIN inscriptions i ON sf.inscription_id = i.id
            INNER JOIN formations fo ON i.formation_id = fo.id
            ORDER BY sf.created_at DESC
        `;

        const result = await pool.query(query);
        const reponses = result.rows || [];

        // Calculer les stats agrégées
        const stats = {
            total: reponses.length,
            conditions_travail: 0,
            qualite_stagiaires: 0,
            support_capdeveo: 0,
            materiel_pedagogique: 0,
            organisation_generale: 0,
            moyenne_globale: 0
        };

        if (reponses.length > 0) {
            let sumCT = 0, sumQS = 0, sumSC = 0, sumMP = 0, sumOG = 0;
            let countCT = 0, countQS = 0, countSC = 0, countMP = 0, countOG = 0;

            reponses.forEach(r => {
                if (r.note_conditions_travail) { sumCT += r.note_conditions_travail; countCT++; }
                if (r.note_qualite_stagiaires) { sumQS += r.note_qualite_stagiaires; countQS++; }
                if (r.note_support_capdeveo) { sumSC += r.note_support_capdeveo; countSC++; }
                if (r.note_materiel_pedagogique) { sumMP += r.note_materiel_pedagogique; countMP++; }
                if (r.note_organisation_generale) { sumOG += r.note_organisation_generale; countOG++; }
            });

            stats.conditions_travail = countCT > 0 ? (sumCT / countCT).toFixed(1) : '-';
            stats.qualite_stagiaires = countQS > 0 ? (sumQS / countQS).toFixed(1) : '-';
            stats.support_capdeveo = countSC > 0 ? (sumSC / countSC).toFixed(1) : '-';
            stats.materiel_pedagogique = countMP > 0 ? (sumMP / countMP).toFixed(1) : '-';
            stats.organisation_generale = countOG > 0 ? (sumOG / countOG).toFixed(1) : '-';

            const totalSum = sumCT + sumQS + sumSC + sumMP + sumOG;
            const totalCount = countCT + countQS + countSC + countMP + countOG;
            stats.moyenne_globale = totalCount > 0 ? (totalSum / totalCount).toFixed(1) : '-';
        }

        res.render('admin/satisfaction-formateurs', {
            reponses,
            stats,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur satisfaction admin:', error);
        res.render('admin/satisfaction-formateurs', {
            reponses: [],
            stats: { total: 0, conditions_travail: '-', qualite_stagiaires: '-', support_capdeveo: '-', materiel_pedagogique: '-', organisation_generale: '-', moyenne_globale: '-' },
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * ========================================
 * QUALIOPI - PREREQUIS FORMATIONS
 * ========================================
 */

/**
 * GET /admin/formations/:id/prerequis
 * Gerer les questions prerequis d'une formation
 */
router.get('/formations/:id/prerequis', async (req, res) => {
    try {
        const { id } = req.params;

        const formationResult = await pool.query('SELECT * FROM formations WHERE id = $1', [id]);
        if (formationResult.rows.length === 0) {
            return res.status(404).render('error', { error: 'Formation non trouvee', message: '' });
        }

        const prerequisResult = await pool.query(
            'SELECT * FROM formations_prerequis WHERE formation_id = $1 ORDER BY ordre ASC',
            [id]
        );

        res.render('admin/formations-prerequis', {
            formation: formationResult.rows[0],
            prerequis: prerequisResult.rows,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur prerequis admin:', error);
        res.redirect('/admin/formations?error=' + encodeURIComponent(error.message));
    }
});

/**
 * POST /admin/formations/:id/prerequis
 * Ajouter une question prerequis
 */
router.post('/formations/:id/prerequis', async (req, res) => {
    try {
        const { id } = req.params;
        const { question, obligatoire } = req.body;

        if (!question || !question.trim()) {
            return res.redirect(`/admin/formations/${id}/prerequis?error=La question est obligatoire`);
        }

        // Determiner l'ordre suivant
        const ordreResult = await pool.query(
            'SELECT COALESCE(MAX(ordre), 0) + 1 as next_ordre FROM formations_prerequis WHERE formation_id = $1',
            [id]
        );

        await pool.query(
            'INSERT INTO formations_prerequis (formation_id, question, ordre, obligatoire) VALUES ($1, $2, $3, $4)',
            [id, question.trim(), ordreResult.rows[0].next_ordre, obligatoire === 'on' || obligatoire === 'true']
        );

        res.redirect(`/admin/formations/${id}/prerequis?success=Question ajoutee`);
    } catch (error) {
        console.error('Erreur ajout prerequis:', error);
        res.redirect(`/admin/formations/${req.params.id}/prerequis?error=` + encodeURIComponent(error.message));
    }
});

/**
 * PUT /admin/formations/prerequis/:id
 * Modifier une question prerequis (AJAX)
 */
router.put('/formations/prerequis/:id', async (req, res) => {
    try {
        const { question, obligatoire, ordre } = req.body;
        await pool.query(
            'UPDATE formations_prerequis SET question = $1, obligatoire = $2, ordre = $3 WHERE id = $4',
            [question, obligatoire, ordre || 0, req.params.id]
        );
        res.json({ success: true });
    } catch (error) {
        console.error('Erreur update prerequis:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * DELETE /admin/formations/prerequis/:id
 * Supprimer une question prerequis (AJAX)
 */
router.delete('/formations/prerequis/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM formations_prerequis WHERE id = $1', [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        console.error('Erreur delete prerequis:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * ========================================
 * QUALIOPI - AUTO-POSITIONNEMENTS STAGIAIRES
 * ========================================
 */

/**
 * GET /admin/auto-positionnements
 * Liste tous les auto-positionnements des stagiaires
 */
router.get('/auto-positionnements', async (req, res) => {
    try {
        const query = `
            SELECT
                ap.*,
                json_build_object('nom', u.nom, 'prenom', u.prenom, 'email', u.email) as stagiaire,
                json_build_object('nom', f.nom, 'type', f.type) as formation
            FROM auto_positionnement_stagiaires ap
            INNER JOIN users u ON ap.stagiaire_id = u.id
            INNER JOIN inscriptions i ON ap.inscription_id = i.id
            INNER JOIN formations f ON i.formation_id = f.id
            ORDER BY ap.created_at DESC
        `;

        const result = await pool.query(query);
        const positionnements = result.rows || [];

        // Pour chaque positionnement, charger les competences
        for (let p of positionnements) {
            const compResult = await pool.query(
                'SELECT * FROM auto_positionnement_competences WHERE auto_positionnement_id = $1 ORDER BY ordre ASC',
                [p.id]
            );
            p.competences = compResult.rows;
        }

        // KPIs
        const totalInscriptions = await pool.query('SELECT COUNT(*) FROM inscriptions WHERE statut IN (\'en_cours\', \'terminee\')');
        const totalAP = positionnements.length;
        const totalComplete = positionnements.filter(p => p.statut === 'complet').length;
        const totalBrouillon = positionnements.filter(p => p.statut === 'brouillon').length;
        const tauxCompletion = parseInt(totalInscriptions.rows[0].count) > 0
            ? Math.round((totalComplete / parseInt(totalInscriptions.rows[0].count)) * 100) : 0;

        // Niveaux moyens par formation
        const niveauxMap = { debutant: 1, intermediaire: 2, avance: 3, expert: 4 };
        const formationNiveaux = {};
        positionnements.forEach(p => {
            if (p.competences && p.competences.length > 0) {
                const fNom = p.formation.nom;
                if (!formationNiveaux[fNom]) formationNiveaux[fNom] = [];
                const avg = p.competences.reduce((s, c) => s + (niveauxMap[c.niveau] || 0), 0) / p.competences.length;
                formationNiveaux[fNom].push(avg);
            }
        });
        const formationStats = Object.entries(formationNiveaux).map(([nom, scores]) => ({
            nom,
            niveauMoyen: (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)
        }));

        // Amenagements demandes
        const amenagements = positionnements.filter(p => p.besoin_amenagement);

        const kpis = {
            totalInscriptions: parseInt(totalInscriptions.rows[0].count),
            totalAP, totalComplete, totalBrouillon, tauxCompletion,
            formationStats, amenagements
        };

        res.render('admin/auto-positionnements', {
            positionnements,
            kpis,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur auto-positionnements admin:', error);
        res.render('admin/auto-positionnements', {
            positionnements: [],
            kpis: { totalInscriptions: 0, totalAP: 0, totalComplete: 0, totalBrouillon: 0, tauxCompletion: 0, formationStats: [], amenagements: [] },
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * ========================================
 * QUALIOPI - SATISFACTION STAGIAIRES
 * ========================================
 */

/**
 * GET /admin/satisfaction-stagiaires
 * Resultats et stats agregees de satisfaction stagiaires
 */
router.get('/satisfaction-stagiaires', async (req, res) => {
    try {
        const query = `
            SELECT
                ss.*,
                json_build_object('nom', u.nom, 'prenom', u.prenom, 'email', u.email) as stagiaire,
                json_build_object('nom', f.nom, 'type', f.type) as formation
            FROM satisfaction_stagiaires ss
            INNER JOIN users u ON ss.stagiaire_id = u.id
            INNER JOIN inscriptions i ON ss.inscription_id = i.id
            INNER JOIN formations f ON i.formation_id = f.id
            ORDER BY ss.created_at DESC
        `;

        const result = await pool.query(query);
        const reponses = result.rows || [];

        // Calculer les stats agregees
        const stats = {
            total: reponses.length,
            contenu_formation: 0,
            qualite_formateur: 0,
            support_pedagogique: 0,
            organisation: 0,
            recommandation: 0,
            moyenne_globale: 0
        };

        if (reponses.length > 0) {
            let sumCF = 0, sumQF = 0, sumSP = 0, sumOR = 0, sumRE = 0;
            let countCF = 0, countQF = 0, countSP = 0, countOR = 0, countRE = 0;

            reponses.forEach(r => {
                if (r.note_contenu_formation) { sumCF += r.note_contenu_formation; countCF++; }
                if (r.note_qualite_formateur) { sumQF += r.note_qualite_formateur; countQF++; }
                if (r.note_support_pedagogique) { sumSP += r.note_support_pedagogique; countSP++; }
                if (r.note_organisation) { sumOR += r.note_organisation; countOR++; }
                if (r.note_recommandation) { sumRE += r.note_recommandation; countRE++; }
            });

            stats.contenu_formation = countCF > 0 ? (sumCF / countCF).toFixed(1) : '-';
            stats.qualite_formateur = countQF > 0 ? (sumQF / countQF).toFixed(1) : '-';
            stats.support_pedagogique = countSP > 0 ? (sumSP / countSP).toFixed(1) : '-';
            stats.organisation = countOR > 0 ? (sumOR / countOR).toFixed(1) : '-';
            stats.recommandation = countRE > 0 ? (sumRE / countRE).toFixed(1) : '-';

            const totalSum = sumCF + sumQF + sumSP + sumOR + sumRE;
            const totalCount = countCF + countQF + countSP + countOR + countRE;
            stats.moyenne_globale = totalCount > 0 ? (totalSum / totalCount).toFixed(1) : '-';
        }

        res.render('admin/satisfaction-stagiaires', {
            reponses,
            stats,
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur satisfaction stagiaires admin:', error);
        res.render('admin/satisfaction-stagiaires', {
            reponses: [],
            stats: { total: 0, contenu_formation: '-', qualite_formateur: '-', support_pedagogique: '-', organisation: '-', recommandation: '-', moyenne_globale: '-' },
            error: 'Erreur lors du chargement'
        });
    }
});

/**
 * ========================================
 * QUALIOPI - POSITIONNEMENT (NC #4, #5)
 * ========================================
 */

/**
 * GET /admin/positionnements
 * Liste tous les questionnaires de positionnement
 */
router.get('/positionnements', async (req, res) => {
    try {
        const query = `
            SELECT
                qp.*,
                json_build_object('nom', s.nom, 'prenom', s.prenom, 'email', s.email) as stagiaire,
                json_build_object('nom', f.nom, 'prenom', f.prenom) as formateur,
                json_build_object('nom', fo.nom, 'type', fo.type) as formation
            FROM questionnaires_positionnement qp
            INNER JOIN users s ON qp.stagiaire_id = s.id
            INNER JOIN users f ON qp.formateur_id = f.id
            INNER JOIN inscriptions i ON qp.inscription_id = i.id
            INNER JOIN formations fo ON i.formation_id = fo.id
            ORDER BY qp.created_at DESC
        `;

        const result = await pool.query(query);

        res.render('admin/positionnements', {
            positionnements: result.rows || [],
            success: req.query.success,
            error: req.query.error
        });
    } catch (error) {
        console.error('Erreur positionnements admin:', error);
        res.render('admin/positionnements', {
            positionnements: [],
            error: 'Erreur lors du chargement'
        });
    }
});

module.exports = router;
