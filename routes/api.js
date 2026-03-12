const express = require('express');
const router = express.Router();
const pool = require('../config/postgres');
const { isAuthenticated } = require('../middleware/auth');

/**
 * Middleware pour vérifier la clé API admin
 * Permet à admin.capdeveo.fr d'accéder aux données
 */
const checkAdminApiKey = (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    const validApiKey = process.env.ADMIN_API_KEY;

    if (apiKey === validApiKey) {
        return next();
    }

    return res.status(401).json({ error: 'Clé API invalide' });
};

/**
 * GET /api/admin/stagiaires
 * Récupérer tous les stagiaires avec leurs formations et heures
 * Accessible uniquement avec clé API
 */
router.get('/admin/stagiaires', checkAdminApiKey, async (req, res) => {
    try {
        // Récupérer tous les stagiaires actifs
        const stagiairesQuery = `
            SELECT
                u.id,
                u.nom,
                u.prenom,
                u.email,
                u.telephone,
                u.is_active,
                u.created_at,
                u.last_login
            FROM users u
            WHERE u.role = 'stagiaire'
            ORDER BY u.nom, u.prenom
        `;

        const stagiairesResult = await pool.query(stagiairesQuery);
        const stagiaires = stagiairesResult.rows;

        // Pour chaque stagiaire, récupérer ses inscriptions et statistiques
        for (let stagiaire of stagiaires) {
            // Récupérer les inscriptions avec formations et formateurs
            const inscriptionsQuery = `
                SELECT
                    i.id,
                    i.formation_id,
                    i.formateur_id,
                    i.date_debut,
                    i.date_fin,
                    i.heures_effectuees,
                    i.heures_restantes,
                    i.statut,
                    i.modalite,
                    i.note_finale,
                    f.nom as formation_nom,
                    f.duree_heures as formation_duree_totale,
                    f.type as formation_type,
                    form.nom as formateur_nom,
                    form.prenom as formateur_prenom
                FROM inscriptions i
                INNER JOIN formations f ON i.formation_id = f.id
                INNER JOIN users form ON i.formateur_id = form.id
                WHERE i.stagiaire_id = $1
                ORDER BY i.date_debut DESC
            `;

            const inscriptionsResult = await pool.query(inscriptionsQuery, [stagiaire.id]);
            stagiaire.inscriptions = inscriptionsResult.rows;

            // Calculer les statistiques globales
            const statsQuery = `
                SELECT
                    COUNT(DISTINCT i.id) as total_formations,
                    COUNT(DISTINCT CASE WHEN i.statut = 'en_cours' THEN i.id END) as formations_en_cours,
                    COUNT(DISTINCT CASE WHEN i.statut = 'terminee' THEN i.id END) as formations_terminees,
                    COALESCE(SUM(i.heures_effectuees), 0) as total_heures_effectuees,
                    COALESCE(SUM(f.duree_heures), 0) as total_heures_prevues,
                    COALESCE(AVG(i.note_finale), 0) as moyenne_notes
                FROM inscriptions i
                INNER JOIN formations f ON i.formation_id = f.id
                WHERE i.stagiaire_id = $1
            `;

            const statsResult = await pool.query(statsQuery, [stagiaire.id]);
            stagiaire.stats = statsResult.rows[0];

            // Récupérer la dernière connexion visio
            const derniereConnexionQuery = `
                SELECT
                    date_session,
                    heure_connexion,
                    duree_minutes
                FROM connexions_visio
                WHERE stagiaire_id = $1
                ORDER BY heure_connexion DESC
                LIMIT 1
            `;

            const derniereConnexionResult = await pool.query(derniereConnexionQuery, [stagiaire.id]);
            stagiaire.derniere_connexion = derniereConnexionResult.rows.length > 0
                ? derniereConnexionResult.rows[0]
                : null;

            // Calculer le total de minutes de connexion visio
            const totalMinutesQuery = `
                SELECT COALESCE(SUM(duree_minutes), 0) as total_minutes_visio
                FROM connexions_visio
                WHERE stagiaire_id = $1
            `;

            const totalMinutesResult = await pool.query(totalMinutesQuery, [stagiaire.id]);
            stagiaire.stats.total_minutes_visio = totalMinutesResult.rows[0].total_minutes_visio;
            stagiaire.stats.total_heures_visio = Math.round(totalMinutesResult.rows[0].total_minutes_visio / 60);
        }

        res.json({
            success: true,
            count: stagiaires.length,
            data: stagiaires
        });

    } catch (error) {
        console.error('Erreur API admin/stagiaires:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// ============================================================
// API PARCOURS / DEVIS / CONVENTIONS (clé API admin)
// ============================================================

/**
 * GET /api/admin/parcours
 * Timeline complète de chaque inscription
 */
router.get('/admin/parcours', checkAdminApiKey, async (req, res) => {
    try {
        const inscriptionsRes = await pool.query(`
            SELECT
                i.id AS inscription_id,
                i.statut AS inscription_statut,
                i.date_debut, i.date_fin,
                i.heures_effectuees,
                i.created_at AS inscription_created_at,
                u.id AS stagiaire_id,
                u.prenom AS stagiaire_prenom,
                u.nom AS stagiaire_nom,
                u.email AS stagiaire_email,
                f.id AS formation_id,
                f.nom AS formation_nom,
                f.duree_heures,
                cv.id AS convention_id,
                cv.statut AS convention_statut,
                cv.date_signature_stagiaire,
                dv.id AS devis_id,
                dv.statut AS devis_statut,
                dv.montant AS devis_montant,
                dv.date_devis,
                (SELECT COUNT(DISTINCT date_presence) FROM signatures_presence sp
                 WHERE sp.inscription_id = i.id) AS nb_presences,
                cre.id AS entretien_id,
                cre.statut AS entretien_statut,
                aps.id AS auto_pos_id,
                aps.statut AS auto_pos_statut,
                sat.id AS satisfaction_id,
                dip.id AS diplome_id,
                dip.numero_diplome,
                (i.formateur_id IS NOT NULL) AS formateur_assigne,
                i.convocation_envoyee,
                i.etapes_parcours
            FROM inscriptions i
            JOIN users u ON u.id = i.stagiaire_id
            JOIN formations f ON f.id = i.formation_id
            LEFT JOIN conventions cv ON cv.inscription_id = i.id
            LEFT JOIN devis dv ON dv.id = cv.devis_id
            LEFT JOIN comptes_rendus_entretien cre ON cre.inscription_id = i.id
            LEFT JOIN auto_positionnement_stagiaires aps ON aps.inscription_id = i.id
            LEFT JOIN satisfaction_stagiaires sat ON sat.inscription_id = i.id
            LEFT JOIN diplomes dip ON dip.inscription_id = i.id
            ORDER BY i.created_at DESC
        `);

        const devisSansConvRes = await pool.query(`
            SELECT d.*, u.prenom AS stagiaire_prenom, u.nom AS stagiaire_nom,
                   u.email AS stagiaire_email, f.nom AS formation_nom
            FROM devis d
            JOIN users u ON u.id = d.stagiaire_id
            JOIN formations f ON f.id = d.formation_id
            LEFT JOIN conventions c ON c.devis_id = d.id
            WHERE c.id IS NULL
            ORDER BY d.created_at DESC
        `);

        const conventionsSansInscRes = await pool.query(`
            SELECT c.*, u.prenom AS stagiaire_prenom, u.nom AS stagiaire_nom,
                   u.email AS stagiaire_email, f.nom AS formation_nom
            FROM conventions c
            JOIN users u ON u.id = c.stagiaire_id
            JOIN formations f ON f.id = c.formation_id
            WHERE c.inscription_id IS NULL
            ORDER BY c.created_at DESC
        `);

        res.json({
            success: true,
            inscriptions: inscriptionsRes.rows,
            devisSansConvention: devisSansConvRes.rows,
            conventionsSansInscription: conventionsSansInscRes.rows
        });
    } catch (error) {
        console.error('Erreur API parcours:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * GET /api/admin/devis
 */
router.get('/admin/devis', checkAdminApiKey, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT d.*, u.prenom AS stagiaire_prenom, u.nom AS stagiaire_nom,
                   u.email AS stagiaire_email, f.nom AS formation_nom,
                   c.id AS convention_id, c.statut AS convention_statut
            FROM devis d
            JOIN users u ON u.id = d.stagiaire_id
            JOIN formations f ON f.id = d.formation_id
            LEFT JOIN conventions c ON c.devis_id = d.id
            ORDER BY d.created_at DESC
        `);
        const stagiaires = await pool.query(
            `SELECT id, prenom, nom, email FROM users WHERE role='stagiaire' AND is_active=true ORDER BY nom, prenom`
        );
        const formations = await pool.query(
            `SELECT id, nom, prix_indicatif FROM formations WHERE actif=true ORDER BY nom`
        );
        res.json({
            success: true,
            devis: result.rows,
            stagiaires: stagiaires.rows,
            formations: formations.rows
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * POST /api/admin/devis
 */
router.post('/admin/devis', checkAdminApiKey, async (req, res) => {
    try {
        const { stagiaire_id, formation_id, montant, date_devis, date_validite, notes } = req.body;
        const result = await pool.query(
            `INSERT INTO devis (stagiaire_id, formation_id, montant, date_devis, date_validite, notes)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
            [stagiaire_id, formation_id, montant, date_devis, date_validite || null, notes || null]
        );
        res.json({ success: true, devis: result.rows[0] });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * PUT /api/admin/devis/:id
 */
router.put('/admin/devis/:id', checkAdminApiKey, async (req, res) => {
    try {
        const { montant, date_devis, date_validite, notes } = req.body;
        await pool.query(
            `UPDATE devis SET montant=$1, date_devis=$2, date_validite=$3, notes=$4, updated_at=NOW() WHERE id=$5`,
            [montant, date_devis, date_validite || null, notes || null, req.params.id]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * POST /api/admin/devis/:id/statut
 */
router.post('/admin/devis/:id/statut', checkAdminApiKey, async (req, res) => {
    try {
        const { statut, motif_refus } = req.body;
        await pool.query(
            `UPDATE devis SET statut=$1, motif_refus=$2, updated_at=NOW() WHERE id=$3`,
            [statut, motif_refus || null, req.params.id]
        );
        let convention = null;
        if (statut === 'accepte') {
            const devisRes = await pool.query(`SELECT * FROM devis WHERE id=$1`, [req.params.id]);
            const d = devisRes.rows[0];
            const exists = await pool.query(`SELECT id FROM conventions WHERE devis_id=$1`, [req.params.id]);
            if (exists.rows.length === 0) {
                const cvRes = await pool.query(
                    `INSERT INTO conventions (devis_id, stagiaire_id, formation_id, montant, date_convention)
                     VALUES ($1,$2,$3,$4,CURRENT_DATE) RETURNING *`,
                    [req.params.id, d.stagiaire_id, d.formation_id, d.montant]
                );
                convention = cvRes.rows[0];
            }
        }
        res.json({ success: true, convention });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * DELETE /api/admin/devis/:id
 */
router.delete('/admin/devis/:id', checkAdminApiKey, async (req, res) => {
    try {
        await pool.query(`DELETE FROM devis WHERE id=$1`, [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * GET /api/admin/conventions
 */
router.get('/admin/conventions', checkAdminApiKey, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT c.*, u.prenom AS stagiaire_prenom, u.nom AS stagiaire_nom,
                   u.email AS stagiaire_email, f.nom AS formation_nom,
                   i.statut AS inscription_statut, i.date_debut AS insc_date_debut, i.date_fin AS insc_date_fin
            FROM conventions c
            JOIN users u ON u.id = c.stagiaire_id
            JOIN formations f ON f.id = c.formation_id
            LEFT JOIN inscriptions i ON i.id = c.inscription_id
            ORDER BY c.created_at DESC
        `);
        res.json({ success: true, conventions: result.rows });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * PUT /api/admin/conventions/:id
 */
router.put('/admin/conventions/:id', checkAdminApiKey, async (req, res) => {
    try {
        const { date_debut, date_fin, montant, notes } = req.body;
        await pool.query(
            `UPDATE conventions SET date_debut=$1, date_fin=$2, montant=$3, notes=$4, updated_at=NOW() WHERE id=$5`,
            [date_debut || null, date_fin || null, montant || null, notes || null, req.params.id]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * POST /api/admin/conventions/:id/signer
 */
router.post('/admin/conventions/:id/signer', checkAdminApiKey, async (req, res) => {
    try {
        await pool.query(
            `UPDATE conventions SET statut='signee', date_signature_stagiaire=NOW(), updated_at=NOW() WHERE id=$1`,
            [req.params.id]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * DELETE /api/admin/conventions/:id
 */
router.delete('/admin/conventions/:id', checkAdminApiKey, async (req, res) => {
    try {
        await pool.query(`DELETE FROM conventions WHERE id=$1`, [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

/**
 * POST /api/admin/inscriptions/:id/etape
 * Toggle une étape du parcours manuellement
 */
router.post('/admin/inscriptions/:id/etape', checkAdminApiKey, async (req, res) => {
    try {
        const { etape, done } = req.body;
        await pool.query(
            `UPDATE inscriptions SET etapes_parcours = etapes_parcours || jsonb_build_object($1::text, $2::boolean), updated_at = NOW() WHERE id = $3`,
            [etape, done, req.params.id]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.use(isAuthenticated);

/**
 * POST /api/visio/connect
 * Enregistrer une connexion à une session visio
 */
router.post('/visio/connect', async (req, res) => {
    try {
        const { inscription_id } = req.body;
        const stagiaire_id = req.session.user.id;

        // Vérifier que l'inscription appartient au stagiaire
        const checkQuery = await pool.query(
            'SELECT * FROM inscriptions WHERE id = $1 AND stagiaire_id = $2',
            [inscription_id, stagiaire_id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        // Obtenir l'IP et le user agent
        const ip_address = req.ip || req.connection.remoteAddress;
        const user_agent = req.headers['user-agent'];

        // Insérer la connexion
        const insertQuery = `
            INSERT INTO connexions_visio (
                inscription_id,
                stagiaire_id,
                date_session,
                heure_connexion,
                ip_address,
                user_agent
            ) VALUES ($1, $2, CURRENT_DATE, CURRENT_TIMESTAMP, $3, $4)
            RETURNING *
        `;

        const result = await pool.query(insertQuery, [
            inscription_id,
            stagiaire_id,
            ip_address,
            user_agent
        ]);

        res.json({ success: true, data: result.rows[0] });
    } catch (error) {
        console.error('Erreur enregistrement connexion:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * POST /api/visio/disconnect
 * Enregistrer une déconnexion
 */
router.post('/visio/disconnect', async (req, res) => {
    try {
        const { connexion_id } = req.body;
        const stagiaire_id = req.session.user.id;

        // Vérifier que la connexion appartient au stagiaire
        const checkQuery = await pool.query(
            'SELECT * FROM connexions_visio WHERE id = $1 AND stagiaire_id = $2',
            [connexion_id, stagiaire_id]
        );

        if (checkQuery.rows.length === 0) {
            return res.status(403).json({ error: 'Accès refusé' });
        }

        // Calculer la durée
        const updateQuery = `
            UPDATE connexions_visio
            SET heure_deconnexion = CURRENT_TIMESTAMP,
                duree_minutes = EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - heure_connexion)) / 60
            WHERE id = $1
            RETURNING *
        `;

        const result = await pool.query(updateQuery, [connexion_id]);

        res.json({ success: true, data: result.rows[0] });
    } catch (error) {
        console.error('Erreur enregistrement déconnexion:', error);
        res.status(500).json({ error: error.message });
    }
});

/**
 * GET /api/visio/last-connection/:inscriptionId
 * Récupérer la dernière connexion non terminée pour une inscription
 */
router.get('/visio/last-connection/:inscriptionId', async (req, res) => {
    try {
        const { inscriptionId } = req.params;
        const stagiaire_id = req.session.user.id;

        const query = `
            SELECT *
            FROM connexions_visio
            WHERE inscription_id = $1
            AND stagiaire_id = $2
            AND heure_deconnexion IS NULL
            ORDER BY heure_connexion DESC
            LIMIT 1
        `;

        const result = await pool.query(query, [inscriptionId, stagiaire_id]);

        res.json({
            success: true,
            data: result.rows.length > 0 ? result.rows[0] : null
        });
    } catch (error) {
        console.error('Erreur récupération dernière connexion:', error);
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
