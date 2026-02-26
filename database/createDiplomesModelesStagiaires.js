const pool = require('../config/postgres');

async function createDiplomesModelesStagiairesTable() {
    try {
        const query = `
            -- Table pour les modèles de diplômes par stagiaire
            CREATE TABLE IF NOT EXISTS diplomes_modeles_stagiaires (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                stagiaire_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                fichier_url TEXT NOT NULL,
                nom_fichier VARCHAR(255) NOT NULL,
                actif BOOLEAN DEFAULT true,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW(),
                UNIQUE(stagiaire_id)
            );

            -- Index pour recherche rapide
            CREATE INDEX IF NOT EXISTS idx_diplomes_modeles_stagiaires_stagiaire
                ON diplomes_modeles_stagiaires(stagiaire_id);
            CREATE INDEX IF NOT EXISTS idx_diplomes_modeles_stagiaires_actif
                ON diplomes_modeles_stagiaires(actif);

            -- Commentaires
            COMMENT ON TABLE diplomes_modeles_stagiaires IS
                'Modèles de diplômes PDF personnalisés par stagiaire';
            COMMENT ON COLUMN diplomes_modeles_stagiaires.stagiaire_id IS
                'Référence au stagiaire (user avec role stagiaire)';
            COMMENT ON COLUMN diplomes_modeles_stagiaires.fichier_url IS
                'URL du fichier PDF du modèle de diplôme personnalisé';
            COMMENT ON COLUMN diplomes_modeles_stagiaires.nom_fichier IS
                'Nom original du fichier';
            COMMENT ON COLUMN diplomes_modeles_stagiaires.actif IS
                'Indique si ce modèle est actif pour le stagiaire';
        `;

        await pool.query(query);
        console.log('✅ Table diplomes_modeles_stagiaires créée avec succès');
    } catch (error) {
        console.error('❌ Erreur lors de la création de la table diplomes_modeles_stagiaires:', error);
        throw error;
    }
}

// Exécution si appelé directement
if (require.main === module) {
    createDiplomesModelesStagiairesTable()
        .then(() => {
            console.log('Migration terminée');
            process.exit(0);
        })
        .catch((error) => {
            console.error('Erreur migration:', error);
            process.exit(1);
        });
}

module.exports = createDiplomesModelesStagiairesTable;
