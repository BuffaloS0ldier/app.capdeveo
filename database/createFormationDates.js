const pool = require('../config/postgres');

async function createFormationDatesTable() {
    try {
        const query = `
            -- Table pour stocker les dates multiples de formation
            CREATE TABLE IF NOT EXISTS formation_dates (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                inscription_id UUID NOT NULL REFERENCES inscriptions(id) ON DELETE CASCADE,
                date_formation DATE NOT NULL,
                heure_debut TIME,
                heure_fin TIME,
                duree_heures NUMERIC(4,2),
                statut VARCHAR(50) DEFAULT 'planifie' CHECK (statut IN ('planifie', 'realise', 'annule')),
                notes TEXT,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
            );

            -- Index pour améliorer les performances
            CREATE INDEX IF NOT EXISTS idx_formation_dates_inscription ON formation_dates(inscription_id);
            CREATE INDEX IF NOT EXISTS idx_formation_dates_date ON formation_dates(date_formation);

            -- Mettre à jour les inscriptions existantes pour utiliser le nouveau système
            -- On garde date_debut et date_fin pour la compatibilité
            -- mais on ajoute une colonne pour indiquer si on utilise le nouveau système
            ALTER TABLE inscriptions ADD COLUMN IF NOT EXISTS use_multiple_dates BOOLEAN DEFAULT false;
        `;

        await pool.query(query);
        console.log('✅ Table formation_dates créée avec succès');
    } catch (error) {
        console.error('❌ Erreur lors de la création de la table formation_dates:', error);
        throw error;
    }
}

// Exécuter si appelé directement
if (require.main === module) {
    createFormationDatesTable()
        .then(() => {
            console.log('Migration terminée');
            process.exit(0);
        })
        .catch(error => {
            console.error('Erreur migration:', error);
            process.exit(1);
        });
}

module.exports = createFormationDatesTable;
