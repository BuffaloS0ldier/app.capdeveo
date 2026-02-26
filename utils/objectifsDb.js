/**
 * Utilitaires pour gérer les objectifs pédagogiques
 * Utilise PostgreSQL directement
 */

const pool = require('../config/postgres');

/**
 * Créer un objectif pédagogique
 */
async function createObjectif(formationId, titre, description, ordre) {
    try {
        const query = `
            INSERT INTO objectifs_pedagogiques (
                formation_id, titre, description, ordre, is_active
            ) VALUES ($1, $2, $3, $4, true)
            RETURNING *
        `;
        const result = await pool.query(query, [formationId, titre, description, ordre || 0]);
        return { data: result.rows[0], error: null };
    } catch (error) {
        console.error('Erreur création objectif:', error.message);
        return { data: null, error: error };
    }
}

/**
 * Récupérer les objectifs d'une formation
 */
async function getObjectifsByFormation(formationId) {
    try {
        const query = `
            SELECT * FROM objectifs_pedagogiques
            WHERE formation_id = $1
            ORDER BY ordre ASC
        `;
        const result = await pool.query(query, [formationId]);
        return { data: result.rows, error: null };
    } catch (error) {
        console.error('Erreur récupération objectifs:', error.message);
        return { data: [], error: error };
    }
}

/**
 * Mettre à jour un objectif
 */
async function updateObjectif(id, titre, description, ordre, isActive) {
    try {
        const query = `
            UPDATE objectifs_pedagogiques
            SET titre = $1, description = $2, ordre = $3, is_active = $4, updated_at = NOW()
            WHERE id = $5
            RETURNING *
        `;
        const result = await pool.query(query, [titre, description, ordre, isActive, id]);
        return { data: result.rows[0], error: null };
    } catch (error) {
        console.error('Erreur mise à jour objectif:', error.message);
        return { data: null, error: error };
    }
}

/**
 * Supprimer un objectif
 */
async function deleteObjectif(id) {
    try {
        const query = 'DELETE FROM objectifs_pedagogiques WHERE id = $1';
        await pool.query(query, [id]);
        return { error: null };
    } catch (error) {
        console.error('Erreur suppression objectif:', error.message);
        return { error: error };
    }
}

module.exports = {
    createObjectif,
    getObjectifsByFormation,
    updateObjectif,
    deleteObjectif
};
