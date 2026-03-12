const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Génère des objectifs pédagogiques pour une formation via Claude
 * @param {Object} formation - { nom, description, duree_heures, niveau, type, programme, public_cible }
 * @returns {Array} - [{ titre, description, ordre }]
 */
async function generateObjectifsPedagogiques(formation) {
    const infos = [
        `Nom : ${formation.nom}`,
        formation.description ? `Description : ${formation.description}` : null,
        formation.duree_heures ? `Durée : ${formation.duree_heures}h` : null,
        formation.niveau ? `Niveau : ${formation.niveau}` : null,
        formation.type ? `Format : ${formation.type}` : null,
        formation.public_cible ? `Public cible : ${formation.public_cible}` : null,
        formation.programme && formation.programme.length
            ? `Programme : ${Array.isArray(formation.programme) ? formation.programme.join(', ') : formation.programme}`
            : null,
    ].filter(Boolean).join('\n');

    const message = await client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        messages: [{
            role: 'user',
            content: `Tu es un expert en ingénierie pédagogique spécialisé en formation professionnelle.
Génère exactement 6 objectifs pédagogiques pour cette formation :

${infos}

Réponds UNIQUEMENT avec un tableau JSON valide, sans texte avant ni après :
[
  {"titre": "...", "description": "...", "ordre": 1},
  ...
]

Règles :
- Chaque titre commence par un verbe d'action à l'infinitif (Maîtriser, Comprendre, Utiliser, Créer, Analyser, Configurer...)
- Chaque titre est court (max 10 mots)
- Chaque description explique concrètement ce que l'apprenant saura faire (1-2 phrases)
- Les objectifs couvrent progressivement du fondamental à l'avancé
- Adapte le niveau de complexité au public et à la durée de la formation`
        }]
    });

    const text = message.content[0].text.trim();
    // Extraire le JSON même si Claude ajoute du texte autour
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) throw new Error('Réponse IA invalide');
    return JSON.parse(match[0]);
}

module.exports = { generateObjectifsPedagogiques };
