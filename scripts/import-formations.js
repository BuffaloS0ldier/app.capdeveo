/**
 * Script pour importer les formations depuis le catalogue
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('../config/postgres');

const cataloguePath = path.join(__dirname, '../Catalogue Complet des Formations de Capdeveo (1) (1).txt');

// Mapping des catégories
const categoriesMap = {
    'BUREAUTIQUE - PACK OFFICE MICROSOFT 365': 'bureautique',
    'COMPTABILITÉ ET GESTION': 'comptabilite',
    'CRÉATION WEB ET E-COMMERCE': 'web',
    'INFOGRAPHIE ET PAO (PUBLICATION ASSISTÉE PAR ORDINATEUR)': 'pao',
    'AUDIOVISUEL': 'audiovisuel',
    'LANGUES ÉTRANGÈRES': 'langues',
    'TECHNOLOGIES ÉMERGENTES': 'technologies'
};

// Mapping des niveaux
function detectNiveau(titre, description) {
    const lower = (titre + description).toLowerCase();
    if (lower.includes('débutant') || lower.includes('initiation')) return 'Initiation';
    if (lower.includes('perfectionnement') || lower.includes('avancé') || lower.includes('intermédiaire')) return 'Perfectionnement';
    if (lower.includes('personnalisé')) return 'Personnalisé';
    return 'Initiation';
}

// Parser le catalogue
function parseCatalogue(content) {
    const lines = content.split('\n');
    const formations = [];
    let currentCategorie = null;
    let currentFormation = null;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();

        // Détection de catégorie (## ...)
        if (line.startsWith('## ')) {
            const categorieName = line.replace(/^##\s*\d+\.\s*/, '').trim();
            currentCategorie = categoriesMap[categorieName] || 'autre';
            console.log(`📁 Catégorie détectée: ${categorieName} (${currentCategorie})`);
            continue;
        }

        // Détection de formation (### ...)
        if (line.startsWith('### ')) {
            // Sauvegarder la formation précédente
            if (currentFormation && currentFormation.nom && currentFormation.description) {
                formations.push(currentFormation);
            }

            // Nouvelle formation
            const nom = line.replace('### ', '').trim();
            currentFormation = {
                nom,
                categorie: currentCategorie,
                description: '',
                duree_heures: 21,
                niveau: null,
                type: 'Présentiel'
            };
            continue;
        }

        // Description
        if (line.startsWith('**Description**') && currentFormation) {
            currentFormation.description = line.replace('**Description** :', '').replace('**Description**:', '').trim();
            continue;
        }

        // Nombre d'heures
        if (line.startsWith('**Nombre d\'heures**') && currentFormation) {
            const heuresMatch = line.match(/(\d+)\s*h/);
            if (heuresMatch) {
                currentFormation.duree_heures = parseInt(heuresMatch[1]);
            } else if (line.toLowerCase().includes('personalisé')) {
                currentFormation.duree_heures = 21; // Par défaut pour personnalisé
            }

            // Détecter le niveau
            currentFormation.niveau = detectNiveau(currentFormation.nom, currentFormation.description);

            continue;
        }

        // Continuer la description si elle est sur plusieurs lignes
        if (currentFormation && currentFormation.description && line && !line.startsWith('**') && !line.startsWith('##') && !line.startsWith('###')) {
            currentFormation.description += ' ' + line;
        }
    }

    // Sauvegarder la dernière formation
    if (currentFormation && currentFormation.nom && currentFormation.description) {
        formations.push(currentFormation);
    }

    return formations;
}

// Créer un slug depuis un nom
function createSlug(nom) {
    return nom
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

// Importer les formations
async function importFormations() {
    console.log('📦 Import des formations depuis le catalogue...\n');

    try {
        // Lire le fichier
        const content = fs.readFileSync(cataloguePath, 'utf8');
        const formations = parseCatalogue(content);

        console.log(`✅ ${formations.length} formations trouvées dans le catalogue\n`);

        // Insérer chaque formation
        let inserted = 0;
        let skipped = 0;

        for (const formation of formations) {
            const slug = createSlug(formation.nom);

            // Vérifier si la formation existe déjà
            const checkQuery = 'SELECT id FROM formations WHERE slug = $1';
            const existing = await pool.query(checkQuery, [slug]);

            if (existing.rows.length > 0) {
                console.log(`⏭️  Formation déjà existante: ${formation.nom}`);
                skipped++;
                continue;
            }

            // Insérer la formation
            const insertQuery = `
                INSERT INTO formations (
                    nom, slug, description, duree_heures, type, niveau,
                    prix_indicatif, eligible_cpf, actif, ordre_affichage
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                RETURNING id
            `;

            const values = [
                formation.nom,
                slug,
                formation.description,
                formation.duree_heures,
                formation.type,
                formation.niveau,
                null, // prix_indicatif (à définir plus tard)
                true, // eligible_cpf
                true, // actif
                inserted // ordre_affichage
            ];

            await pool.query(insertQuery, values);
            console.log(`✅ Formation créée: ${formation.nom} (${formation.duree_heures}h - ${formation.niveau})`);
            inserted++;
        }

        console.log('\n═══════════════════════════════════════════════');
        console.log('📊 RÉSULTAT');
        console.log('═══════════════════════════════════════════════');
        console.log(`✅ Formations créées: ${inserted}`);
        console.log(`⏭️  Formations ignorées (déjà existantes): ${skipped}`);
        console.log(`📦 Total dans le catalogue: ${formations.length}`);

        process.exit(0);
    } catch (error) {
        console.error('❌ Erreur lors de l\'import:', error.message);
        console.error(error);
        process.exit(1);
    }
}

importFormations();
