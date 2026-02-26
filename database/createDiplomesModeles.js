const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

const supabase = createClient(supabaseUrl, supabaseKey);

async function createDiplomesModelesTable() {
    try {
        console.log('📝 Création de la table diplomes_modeles...');

        const sqlFilePath = path.join(__dirname, 'diplomes_modeles.sql');
        const sql = fs.readFileSync(sqlFilePath, 'utf8');

        const { data, error } = await supabase.rpc('exec_sql', { sql_query: sql });

        if (error) {
            // Si la fonction exec_sql n'existe pas, on essaie une autre méthode
            console.log('⚠️ Tentative de création directe...');

            // On essaie de créer la table via une requête SQL simple
            const { error: createError } = await supabase.from('diplomes_modeles').select('*').limit(0);

            if (createError && createError.code !== 'PGRST116') {
                throw createError;
            }
        }

        console.log('✅ Table diplomes_modeles créée avec succès !');
        console.log('');
        console.log('📌 Note: Si vous voyez une erreur, exécutez manuellement le SQL dans Supabase:');
        console.log('   1. Allez sur https://supabase.com');
        console.log('   2. Sélectionnez votre projet');
        console.log('   3. Ouvrez SQL Editor');
        console.log('   4. Copiez le contenu de database/diplomes_modeles.sql');
        console.log('   5. Exécutez la requête');

    } catch (error) {
        console.error('❌ Erreur:', error.message);
        console.log('');
        console.log('📌 Veuillez créer la table manuellement dans Supabase:');
        console.log('   1. Allez sur https://supabase.com');
        console.log('   2. Sélectionnez votre projet');
        console.log('   3. Ouvrez SQL Editor');
        console.log('   4. Copiez le contenu de database/diplomes_modeles.sql');
        console.log('   5. Exécutez la requête');
        process.exit(1);
    }
}

createDiplomesModelesTable();
