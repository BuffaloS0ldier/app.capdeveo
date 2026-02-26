const pool = require('../config/postgres');

async function addNombreJoursColumn() {
    const client = await pool.connect();

    try {
        console.log('🔄 Ajout de la colonne nombre_jours à la table formations...');

        // Ajouter la colonne nombre_jours à la table formations
        await client.query(`
            ALTER TABLE formations
            ADD COLUMN IF NOT EXISTS nombre_jours INTEGER DEFAULT 1;
        `);

        console.log('✅ Colonne nombre_jours ajoutée à la table formations');

        // Mettre à jour les formations existantes sans valeur
        await client.query(`
            UPDATE formations
            SET nombre_jours = 1
            WHERE nombre_jours IS NULL;
        `);

        console.log('✅ Formations existantes mises à jour avec nombre_jours = 1');

        console.log('🔄 Ajout de la colonne jours_effectues à la table inscriptions...');

        // Ajouter la colonne jours_effectues à la table inscriptions
        await client.query(`
            ALTER TABLE inscriptions
            ADD COLUMN IF NOT EXISTS jours_effectues INTEGER DEFAULT 0;
        `);

        console.log('✅ Colonne jours_effectues ajoutée à la table inscriptions');

        // Mettre à jour les inscriptions existantes
        await client.query(`
            UPDATE inscriptions
            SET jours_effectues = 0
            WHERE jours_effectues IS NULL;
        `);

        console.log('✅ Inscriptions existantes mises à jour avec jours_effectues = 0');

        console.log('');
        console.log('🎉 Migration terminée avec succès !');

    } catch (error) {
        console.error('❌ Erreur lors de la migration:', error);
        throw error;
    } finally {
        client.release();
        await pool.end();
    }
}

addNombreJoursColumn();
