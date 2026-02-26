/**
 * Middleware d'authentification
 */
function isAuthenticated(req, res, next) {
    if (req.session && req.session.user) {
        return next();
    }
    res.redirect('/login?error=' + encodeURIComponent('Vous devez être connecté'));
}

/**
 * Middleware pour vérifier le rôle Admin
 */
function isAdmin(req, res, next) {
    if (req.session && req.session.user && req.session.user.role === 'admin') {
        return next();
    }
    res.status(403).render('error', {
        error: 'Accès refusé',
        message: 'Vous n\'avez pas les droits nécessaires pour accéder à cette page'
    });
}

/**
 * Middleware pour vérifier le rôle Formateur
 */
function isFormateur(req, res, next) {
    if (req.session && req.session.user && req.session.user.role === 'formateur') {
        return next();
    }
    res.status(403).render('error', {
        error: 'Accès refusé',
        message: 'Vous n\'avez pas les droits nécessaires pour accéder à cette page'
    });
}

/**
 * Middleware pour vérifier le rôle Stagiaire
 */
function isStagiaire(req, res, next) {
    if (req.session && req.session.user && req.session.user.role === 'stagiaire') {
        return next();
    }
    res.status(403).render('error', {
        error: 'Accès refusé',
        message: 'Vous n\'avez pas les droits nécessaires pour accéder à cette page'
    });
}

module.exports = {
    isAuthenticated,
    isAdmin,
    isFormateur,
    isStagiaire
};
