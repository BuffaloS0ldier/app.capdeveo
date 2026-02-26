/**
 * Script pour créer le premier administrateur
 */

require('dotenv').config();
const pool = require('../config/postgres');
const bcrypt = require('bcryptjs');

async function createAdmin() {
    console.log('👤 Création du premier administrateur...\n');

    const email = 'admin@capdeveo.fr';
    const password = 'admin123';
    const nom = 'Admin';
    const prenom = 'Capdeveo';

    try {
        // Vérifier si l'admin existe déjà
        const checkQuery = 'SELECT id FROM users WHERE email = $1';
        const existing = await pool.query(checkQuery, [email]);

        if (existing.rows.length > 0) {
            console.log('⚠️  Un administrateur avec cet email existe déjà');
            process.exit(0);
        }

        // Hasher le mot de passe
        const hashedPassword = await bcrypt.hash(password, 10);

        // Créer l'administrateur
        const insertQuery = `
            INSERT INTO users (email, password, nom, prenom, role, is_active)
            VALUES ($1, $2, $3, $4, 'admin', true)
            RETURNING id, email, nom, prenom, role
        `;

        const result = await pool.query(insertQuery, [email, hashedPassword, nom, prenom]);
        const admin = result.rows[0];

        console.log('✅ Administrateur créé avec succès!\n');
        console.log('📧 Email:', admin.email);
        console.log('🔑 Mot de passe:', password);
        console.log('👤 Nom:', admin.nom, admin.prenom);
        console.log('🎭 Rôle:', admin.role);
        console.log('\n⚠️  Changez le mot de passe après la première connexion!');

        process.exit(0);
    } catch (error) {
        console.error('❌ Erreur:', error.message);
        process.exit(1);
    }
}

createAdmin();
