/**
 * Runner: Migration Positionnement enrichi + Refonte Evaluations
 * Usage: node database/run_migration_phase1.js
 */
require('dotenv').config();
const pool = require('../config/postgres');

const steps = [
    {
        name: '1a. Ajouter colonnes auto_positionnement_stagiaires',
        sql: `ALTER TABLE auto_positionnement_stagiaires
              ADD COLUMN IF NOT EXISTS contexte_usage TEXT[],
              ADD COLUMN IF NOT EXISTS attentes TEXT[],
              ADD COLUMN IF NOT EXISTS date_validation TIMESTAMPTZ,
              ADD COLUMN IF NOT EXISTS obligatoire BOOLEAN DEFAULT true`
    },
    {
        name: '1a. Supprimer ancienne contrainte statut',
        sql: `DO $$ BEGIN
                ALTER TABLE auto_positionnement_stagiaires DROP CONSTRAINT auto_positionnement_stagiaires_statut_check;
              EXCEPTION WHEN undefined_object THEN NULL;
              END $$`
    },
    {
        name: '1a. Migrer statut en_cours -> brouillon',
        sql: `UPDATE auto_positionnement_stagiaires SET statut = 'brouillon' WHERE statut = 'en_cours'`
    },
    {
        name: '1a. Migrer statut complete -> complet',
        sql: `UPDATE auto_positionnement_stagiaires SET statut = 'complet' WHERE statut = 'complete'`
    },
    {
        name: '1a. Ajouter nouvelle contrainte statut',
        sql: `ALTER TABLE auto_positionnement_stagiaires ADD CONSTRAINT auto_positionnement_stagiaires_statut_check
              CHECK (statut IN ('brouillon', 'complet'))`
    },
    {
        name: '1b. Creer formations_prerequis',
        sql: `CREATE TABLE IF NOT EXISTS formations_prerequis (
                id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
                formation_id UUID NOT NULL REFERENCES formations(id) ON DELETE CASCADE,
                question TEXT NOT NULL,
                ordre INTEGER DEFAULT 0,
                obligatoire BOOLEAN DEFAULT true,
                created_at TIMESTAMPTZ DEFAULT NOW()
              )`
    },
    {
        name: '1b. Index formations_prerequis',
        sql: `CREATE INDEX IF NOT EXISTS idx_formations_prerequis_formation ON formations_prerequis(formation_id)`
    },
    {
        name: '1c. Creer positionnement_prerequis_reponses',
        sql: `CREATE TABLE IF NOT EXISTS positionnement_prerequis_reponses (
                id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
                auto_positionnement_id UUID NOT NULL REFERENCES auto_positionnement_stagiaires(id) ON DELETE CASCADE,
                prerequis_id UUID NOT NULL REFERENCES formations_prerequis(id) ON DELETE CASCADE,
                reponse VARCHAR(50) NOT NULL CHECK (reponse IN ('oui_parfaitement', 'oui_reviser', 'non')),
                commentaire TEXT,
                UNIQUE(auto_positionnement_id, prerequis_id)
              )`
    },
    {
        name: '1d. Renommer evaluations_acquis -> evaluations_acquis_old',
        sql: `DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'evaluations_acquis' AND table_schema = 'public') THEN
                    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'evaluations_acquis_old' AND table_schema = 'public') THEN
                        ALTER TABLE evaluations_acquis RENAME TO evaluations_acquis_old;
                    END IF;
                END IF;
              END $$`
    },
    {
        name: '1e. Creer evaluations',
        sql: `CREATE TABLE IF NOT EXISTS evaluations (
                id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
                inscription_id UUID NOT NULL UNIQUE REFERENCES inscriptions(id) ON DELETE CASCADE,
                formateur_id UUID NOT NULL REFERENCES users(id),
                note_globale DECIMAL(5,2),
                statut VARCHAR(20) NOT NULL DEFAULT 'en_cours' CHECK (statut IN ('en_cours', 'acquis', 'partiel', 'non_acquis')),
                commentaire TEXT,
                date_evaluation DATE DEFAULT CURRENT_DATE,
                duree_saisie_secondes INTEGER,
                created_at TIMESTAMPTZ DEFAULT NOW(),
                updated_at TIMESTAMPTZ DEFAULT NOW()
              )`
    },
    {
        name: '1e. Index evaluations',
        sql: `CREATE INDEX IF NOT EXISTS idx_evaluations_formateur ON evaluations(formateur_id)`
    },
    {
        name: '1e. Index evaluations inscription',
        sql: `CREATE INDEX IF NOT EXISTS idx_evaluations_inscription ON evaluations(inscription_id)`
    },
    {
        name: '1f. Creer evaluations_objectifs',
        sql: `CREATE TABLE IF NOT EXISTS evaluations_objectifs (
                id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
                evaluation_id UUID NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
                objectif_id UUID NOT NULL REFERENCES objectifs_pedagogiques(id) ON DELETE CASCADE,
                statut VARCHAR(20) NOT NULL CHECK (statut IN ('acquis', 'en_cours', 'non_acquis')),
                commentaire TEXT,
                UNIQUE(evaluation_id, objectif_id)
              )`
    },
    {
        name: '1f. Index evaluations_objectifs',
        sql: `CREATE INDEX IF NOT EXISTS idx_evaluations_objectifs_evaluation ON evaluations_objectifs(evaluation_id)`
    },
    {
        name: '1g. Creer evaluations_templates_commentaires',
        sql: `CREATE TABLE IF NOT EXISTS evaluations_templates_commentaires (
                id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
                formateur_id UUID REFERENCES users(id) ON DELETE CASCADE,
                categorie VARCHAR(50) NOT NULL CHECK (categorie IN ('excellent', 'bon', 'moyen', 'insuffisant')),
                texte TEXT NOT NULL,
                ordre INTEGER DEFAULT 0
              )`
    },
    {
        name: '1g. Inserer templates par defaut',
        sql: `INSERT INTO evaluations_templates_commentaires (formateur_id, categorie, texte, ordre)
              SELECT NULL, v.categorie, v.texte, v.ordre FROM (VALUES
                ('excellent', 'Excellente maitrise de l''ensemble des objectifs. Le stagiaire fait preuve d''une grande autonomie.', 1),
                ('excellent', 'Tres bon niveau. Les competences sont acquises et maitrisees avec aisance.', 2),
                ('excellent', 'Travail remarquable. Le stagiaire depasse les attentes sur l''ensemble des objectifs.', 3),
                ('bon', 'Bon niveau general. La plupart des objectifs sont acquis. Quelques points a consolider.', 4),
                ('bon', 'Progression satisfaisante. Les competences principales sont en bonne voie d''acquisition.', 5),
                ('bon', 'Niveau correct. Le stagiaire montre une bonne comprehension des concepts fondamentaux.', 6),
                ('moyen', 'Niveau en cours d''acquisition. Des efforts supplementaires sont necessaires sur certains objectifs.', 7),
                ('moyen', 'Progression a poursuivre. Les bases sont presentes mais necessitent un approfondissement.', 8),
                ('moyen', 'Resultat mitige. Certains objectifs sont acquis mais d''autres demandent plus de travail.', 9),
                ('insuffisant', 'Niveau insuffisant sur la majorite des objectifs. Un accompagnement renforce est recommande.', 10),
                ('insuffisant', 'Les objectifs ne sont pas atteints. Une remise a niveau est necessaire avant de progresser.', 11),
                ('insuffisant', 'Difficultes importantes constatees. Un plan d''action specifique doit etre mis en place.', 12)
              ) AS v(categorie, texte, ordre)
              WHERE NOT EXISTS (SELECT 1 FROM evaluations_templates_commentaires WHERE formateur_id IS NULL LIMIT 1)`
    },
    {
        name: '1h. Migrer evaluations_acquis_old -> evaluations',
        sql: `INSERT INTO evaluations (inscription_id, formateur_id, note_globale, statut, commentaire, date_evaluation, created_at, updated_at)
              SELECT
                ea.inscription_id,
                ea.formateur_id,
                AVG(ea.note)::DECIMAL(5,2) as note_globale,
                CASE
                    WHEN COUNT(*) FILTER (WHERE ea.statut = 'acquis') = COUNT(*) THEN 'acquis'
                    WHEN COUNT(*) FILTER (WHERE ea.statut = 'non_acquis') = COUNT(*) THEN 'non_acquis'
                    WHEN COUNT(*) FILTER (WHERE ea.statut = 'acquis') > 0 THEN 'partiel'
                    ELSE 'en_cours'
                END as statut,
                NULL as commentaire,
                MAX(ea.evaluated_at)::DATE as date_evaluation,
                MIN(ea.created_at) as created_at,
                MAX(ea.updated_at) as updated_at
              FROM evaluations_acquis_old ea
              GROUP BY ea.inscription_id, ea.formateur_id
              ON CONFLICT (inscription_id) DO NOTHING`
    },
    {
        name: '1h. Migrer evaluations_acquis_old -> evaluations_objectifs',
        sql: `INSERT INTO evaluations_objectifs (evaluation_id, objectif_id, statut, commentaire)
              SELECT
                e.id as evaluation_id,
                ea.objectif_id,
                ea.statut,
                ea.commentaire
              FROM evaluations_acquis_old ea
              INNER JOIN evaluations e ON e.inscription_id = ea.inscription_id
              ON CONFLICT (evaluation_id, objectif_id) DO NOTHING`
    }
];

async function runMigration() {
    const client = await pool.connect();
    try {
        console.log('🚀 Debut de la migration (' + steps.length + ' etapes)...\n');

        for (let i = 0; i < steps.length; i++) {
            const step = steps[i];
            try {
                await client.query(step.sql);
                console.log(`  ✅ [${i + 1}/${steps.length}] ${step.name}`);
            } catch (err) {
                if (err.message.includes('already exists') || err.message.includes('does not exist')) {
                    console.log(`  ⚠️  [${i + 1}/${steps.length}] ${step.name} - Skip: ${err.message.substring(0, 60)}`);
                } else {
                    console.error(`  ❌ [${i + 1}/${steps.length}] ${step.name}`);
                    throw err;
                }
            }
        }

        console.log('\n✅ Migration terminee avec succes!');

        // Verification
        console.log('\n📊 Verification des tables:');
        const tables = ['formations_prerequis', 'positionnement_prerequis_reponses', 'evaluations', 'evaluations_objectifs', 'evaluations_templates_commentaires'];
        for (const table of tables) {
            const result = await client.query(`SELECT COUNT(*) FROM ${table}`);
            console.log(`  - ${table}: ${result.rows[0].count} lignes`);
        }

        const colCheck = await client.query(`
            SELECT column_name FROM information_schema.columns
            WHERE table_name = 'auto_positionnement_stagiaires'
            AND column_name IN ('contexte_usage', 'attentes', 'date_validation', 'obligatoire')
        `);
        console.log(`  - auto_positionnement_stagiaires: ${colCheck.rows.length}/4 nouvelles colonnes`);

    } catch (error) {
        console.error('\n❌ Erreur migration:', error.message);
        process.exit(1);
    } finally {
        client.release();
        await pool.end();
    }
}

runMigration();
