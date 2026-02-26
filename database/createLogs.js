require('dotenv').config();
const pool = require('../config/postgres');

async function createLogsTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS logs (
                id SERIAL PRIMARY KEY,
                user_id UUID NOT NULL,
                user_role VARCHAR(50) NOT NULL,
                action VARCHAR(255) NOT NULL,
                details TEXT,
                ip_address VARCHAR(45),
                user_agent TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_logs_user_id ON logs(user_id);
            CREATE INDEX IF NOT EXISTS idx_logs_created_at ON logs(created_at);
            CREATE INDEX IF NOT EXISTS idx_logs_user_role ON logs(user_role);
        `);

        console.log('✅ Table logs créée avec succès');
        process.exit(0);
    } catch (error) {
        console.error('❌ Erreur lors de la création de la table logs:', error);
        process.exit(1);
    }
}

createLogsTable();
