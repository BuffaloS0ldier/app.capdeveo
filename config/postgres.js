/**
 * Connexion PostgreSQL locale
 * Configuration pour Capdeveo avec PostgreSQL local
 */

const { Pool } = require('pg');

// Vérifier que DATABASE_URL est défini
if (!process.env.DATABASE_URL) {
    console.error('❌ DATABASE_URL manquant dans .env');
    console.error('   Ajoutez: DATABASE_URL=postgresql://capdeveo_user:capdeveo2024@localhost:5432/capdeveo');
    process.exit(1);
}

// Créer le pool de connexions
const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

// Tester la connexion
pool.query('SELECT NOW()')
    .then(() => {
        console.log('✅ Connexion PostgreSQL réussie!');
    })
    .catch((error) => {
        console.error('❌ Connexion PostgreSQL échouée:', error.message);
        process.exit(1);
    });

module.exports = pool;
