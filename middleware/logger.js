const db = require('../config/db');

/**
 * Middleware pour enregistrer les logs des actions utilisateur
 * Enregistre automatiquement toutes les requêtes POST, PUT, DELETE
 * Et certaines requêtes GET importantes (consultations support, téléchargements)
 */
async function logAction(req, res, next) {
    // Sauvegarder les méthodes originales
    const originalJson = res.json.bind(res);
    const originalRedirect = res.redirect.bind(res);
    const originalSend = res.send.bind(res);

    // Fonction pour logger l'action
    const shouldLog = () => {
        if (!req.session || !req.session.user) return false;

        // Logger toutes les modifications (POST, PUT, DELETE, PATCH)
        if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
            const ignoredRoutes = ['/logout', '/login'];
            return !ignoredRoutes.some(route => req.path.includes(route));
        }

        // Logger certaines consultations GET importantes
        if (req.method === 'GET') {
            // Consultation des pages support
            if (req.path.includes('/support') || req.path.includes('/aide')) {
                return true;
            }
            // Téléchargements de documents
            if (req.path.includes('/download') || req.path.includes('/telecharger')) {
                return true;
            }
            // Consultation des logs par admin
            if (req.path === '/admin/logs') {
                return true;
            }
        }

        return false;
    };

    const performLog = () => {
        if (shouldLog()) {
            // Utiliser req.session.user au lieu de req.user
            logUserAction(req, res.statusCode).catch(err => {
                console.error('Erreur log:', err);
            });
        }
    };

    // Intercepter res.json
    res.json = function(data) {
        performLog();
        return originalJson(data);
    };

    // Intercepter res.redirect
    res.redirect = function(...args) {
        performLog();
        return originalRedirect(...args);
    };

    // Intercepter res.send
    res.send = function(data) {
        performLog();
        return originalSend(data);
    };

    next();
}

/**
 * Fonction pour enregistrer manuellement une action
 * Utilisable directement dans les routes
 */
async function logUserAction(req, statusCode = 200) {
    try {
        const user = req.session?.user || req.user;
        if (!user) return;

        const action = getActionFromRequest(req);
        const details = getDetailsFromRequest(req);

        await db.from('logs').insert({
            user_id: user.id,
            user_role: user.role,
            action: action,
            details: details,
            ip_address: req.ip || req.connection.remoteAddress,
            user_agent: req.get('user-agent') || 'Unknown'
        });
    } catch (error) {
        console.error('Erreur lors de l\'enregistrement du log:', error);
        // Ne pas bloquer l'application si le logging échoue
    }
}

/**
 * Détermine l'action effectuée à partir de la requête
 */
function getActionFromRequest(req) {
    const path = req.path;
    const method = req.method;

    // Détection des actions courantes
    if (path.includes('/auto-positionnement') && path.includes('/valider')) return 'Validation définitive test de positionnement';
    if (path.includes('/auto-positionnement') && method === 'POST') return 'Enregistrement test de positionnement';
    if (path.includes('/positionnement') && path.includes('/complete') && method === 'POST') return 'Positionnement formateur marqué complet';
    if (path.includes('/positionnement') && method === 'POST') return 'Enregistrement positionnement formateur';

    if (path.includes('/evaluations') && method === 'POST') return 'Création évaluation';
    if (path.includes('/evaluations') && method === 'PUT') return 'Modification évaluation';
    if (path.includes('/evaluations') && method === 'DELETE') return 'Suppression évaluation';

    if (path.includes('/absences') && method === 'POST') return 'Déclaration absence';
    if (path.includes('/absences') && method === 'PUT') return 'Modification absence';
    if (path.includes('/absences') && method === 'DELETE') return 'Suppression absence';

    if (path.includes('/connexions') && method === 'POST') return 'Ajout connexion visio';
    if (path.includes('/connexions') && method === 'PUT') return 'Modification connexion';
    if (path.includes('/connexions') && method === 'DELETE') return 'Suppression connexion';

    // Actions sur les supports pédagogiques (plus détaillées)
    if (path.includes('/supports')) {
        if (method === 'POST') {
            // Déterminer si c'est un fichier ou un lien
            if (req.file) {
                return `Ajout support - Document: ${req.file.originalname}`;
            } else if (req.body?.lien_externe) {
                return `Ajout support - Lien: ${req.body.lien_externe}`;
            }
            return 'Ajout support';
        }
        if (method === 'PUT') return 'Modification support';
        if (method === 'DELETE') return 'Suppression support';
        if (path.includes('/download') && method === 'GET') {
            return 'Téléchargement support';
        }
    }

    // Consultation des pages
    if (method === 'GET') {
        if (path.includes('/admin/support')) return 'Consultation page supports (Admin)';
        if (path.includes('/stagiaire/support')) return 'Consultation page supports (Stagiaire)';
        if (path.includes('/formateur/support')) return 'Consultation page supports (Formateur)';
        if (path.includes('/admin/aide')) return 'Consultation tickets aide (Admin)';
        if (path.includes('/stagiaire/aide')) return 'Consultation page aide (Stagiaire)';
        if (path.includes('/admin/logs')) return 'Consultation logs';
    }

    if (path.includes('/formations') && method === 'POST') return 'Création formation';
    if (path.includes('/formations') && method === 'PUT') return 'Modification formation';
    if (path.includes('/formations') && method === 'DELETE') return 'Suppression formation';

    if (path.includes('/stagiaires') && method === 'POST') return 'Ajout stagiaire';
    if (path.includes('/stagiaires') && method === 'PUT') return 'Modification stagiaire';
    if (path.includes('/stagiaires') && method === 'DELETE') return 'Suppression stagiaire';

    if (path.includes('/formateurs') && method === 'POST') return 'Ajout formateur';
    if (path.includes('/formateurs') && method === 'PUT') return 'Modification formateur';
    if (path.includes('/formateurs') && method === 'DELETE') return 'Suppression formateur';

    if (path.includes('/diplomes') && method === 'POST') return 'Génération diplôme';

    if (path.includes('/tickets')) {
        if (method === 'POST' && path.includes('/message')) return 'Ajout message ticket';
        if (method === 'POST') return 'Création ticket';
        if (method === 'PUT') return 'Modification ticket';
        if (method === 'DELETE') return 'Suppression ticket';
    }

    // Action générique basée sur la méthode HTTP
    const methodActions = {
        'POST': 'Création',
        'PUT': 'Modification',
        'DELETE': 'Suppression',
        'PATCH': 'Mise à jour',
        'GET': 'Consultation'
    };

    return `${methodActions[method] || method} - ${path}`;
}

/**
 * Extrait les détails pertinents de la requête
 */
function getDetailsFromRequest(req) {
    const details = {
        path: req.path,
        method: req.method,
        timestamp: new Date().toISOString()
    };

    // Ajouter les informations de fichier si présent (pour les uploads)
    if (req.file) {
        details.file = {
            name: req.file.originalname,
            size: `${(req.file.size / 1024).toFixed(2)} KB`,
            mimetype: req.file.mimetype,
            destination: req.file.destination,
            filename: req.file.filename
        };
    }

    // Ajouter les paramètres si présents (sans les mots de passe)
    if (req.body && Object.keys(req.body).length > 0) {
        const sanitizedBody = { ...req.body };
        delete sanitizedBody.password;
        delete sanitizedBody.mot_de_passe;

        // Détails spécifiques pour les supports
        if (req.path.includes('/supports')) {
            if (sanitizedBody.titre) details.titre_support = sanitizedBody.titre;
            if (sanitizedBody.type) details.type_support = sanitizedBody.type;
            if (sanitizedBody.lien_externe) details.lien_externe = sanitizedBody.lien_externe;
            if (sanitizedBody.formation_id) details.formation_id = sanitizedBody.formation_id;
            if (sanitizedBody.categorie) details.categorie = sanitizedBody.categorie;
            if (sanitizedBody.visible_stagiaires !== undefined) {
                details.visible_stagiaires = sanitizedBody.visible_stagiaires ? 'Oui' : 'Non';
            }
        }

        // Détails spécifiques pour les tickets
        if (req.path.includes('/tickets') || req.path.includes('/aide')) {
            if (sanitizedBody.sujet) details.sujet_ticket = sanitizedBody.sujet;
            if (sanitizedBody.priorite) details.priorite = sanitizedBody.priorite;
            if (sanitizedBody.statut) details.statut = sanitizedBody.statut;
            if (sanitizedBody.message) details.message = sanitizedBody.message.substring(0, 200) + (sanitizedBody.message.length > 200 ? '...' : '');
        }

        details.body = sanitizedBody;
    }

    // Ajouter les paramètres d'URL
    if (req.params && Object.keys(req.params).length > 0) {
        details.params = req.params;
    }

    // Ajouter les query params pour les consultations GET
    if (req.query && Object.keys(req.query).length > 0) {
        details.query = req.query;
    }

    return JSON.stringify(details);
}

/**
 * Fonction pour enregistrer une erreur
 * À utiliser dans les blocs catch
 */
async function logError(req, error, context = '') {
    try {
        const user = req.session?.user || req.user;
        if (!user) return;

        const action = `ERREUR${context ? ' - ' + context : ''}: ${error.message || 'Erreur inconnue'}`;
        const details = {
            path: req.path,
            method: req.method,
            error_message: error.message,
            error_stack: error.stack,
            error_name: error.name,
            context: context,
            timestamp: new Date().toISOString()
        };

        // Ajouter les détails de la requête
        if (req.body && Object.keys(req.body).length > 0) {
            const sanitizedBody = { ...req.body };
            delete sanitizedBody.password;
            delete sanitizedBody.mot_de_passe;
            details.body = sanitizedBody;
        }

        if (req.params && Object.keys(req.params).length > 0) {
            details.params = req.params;
        }

        await db.from('logs').insert({
            user_id: user.id,
            user_role: user.role,
            action: action,
            details: JSON.stringify(details),
            ip_address: req.ip || req.connection.remoteAddress,
            user_agent: req.get('user-agent') || 'Unknown'
        });
    } catch (logError) {
        console.error('Erreur lors de l\'enregistrement du log d\'erreur:', logError);
    }
}

module.exports = {
    logAction,
    logUserAction,
    logError
};
