const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { sendPasswordResetEmail, generateResetToken } = require('../services/emailService');

/**
 * GET /login - Page de connexion
 */
router.get('/login', (req, res) => {
    if (req.session.user) {
        return res.redirect('/');
    }
    res.render('login', {
        error: req.query.error || null,
        success: req.query.success || null
    });
});

/**
 * POST /login - Traitement de la connexion
 */
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.redirect('/login?error=' + encodeURIComponent('Email et mot de passe requis'));
        }

        const { data: user, error } = await db
            .from('users')
            .select('*')
            .eq('email', email.toLowerCase())
            .single();

        if (error || !user) {
            return res.redirect('/login?error=' + encodeURIComponent('Email ou mot de passe incorrect'));
        }

        if (!user.is_active) {
            return res.redirect('/login?error=' + encodeURIComponent('Compte désactivé'));
        }

        const passwordMatch = await bcrypt.compare(password, user.password);

        if (!passwordMatch) {
            return res.redirect('/login?error=' + encodeURIComponent('Email ou mot de passe incorrect'));
        }

        // Mise à jour du dernier login
        await db
            .from('users')
            .update({ last_login: new Date().toISOString() })
            .eq('id', user.id);

        // Création de la session
        req.session.user = {
            id: user.id,
            email: user.email,
            nom: user.nom,
            prenom: user.prenom,
            role: user.role,
            onboarding_complete: user.onboarding_complete
        };

        // Redirection onboarding si première connexion (sauf admin)
        if (!user.onboarding_complete && user.role !== 'admin') {
            if (user.role === 'formateur') {
                return res.redirect('/formateur/onboarding');
            } else if (user.role === 'stagiaire') {
                return res.redirect('/stagiaire/onboarding');
            }
        }

        // Redirection selon le rôle
        switch (user.role) {
            case 'admin':
                res.redirect('/admin/dashboard');
                break;
            case 'formateur':
                res.redirect('/formateur/dashboard');
                break;
            case 'stagiaire':
                res.redirect('/stagiaire/dashboard');
                break;
            default:
                res.redirect('/');
        }

    } catch (error) {
        console.error('Erreur login:', error);
        res.redirect('/login?error=' + encodeURIComponent('Erreur lors de la connexion'));
    }
});

/**
 * GET /logout - Déconnexion
 */
router.get('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error('Erreur logout:', err);
        }
        res.redirect('/login?success=' + encodeURIComponent('Vous êtes déconnecté'));
    });
});

/**
 * GET /forgot-password - Page de demande de réinitialisation
 */
router.get('/forgot-password', (req, res) => {
    res.render('forgot-password', {
        error: null,
        success: null
    });
});

/**
 * POST /forgot-password - Traitement de la demande de réinitialisation
 */
router.post('/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.render('forgot-password', {
                error: 'Veuillez entrer votre adresse email',
                success: null
            });
        }

        // Rechercher l'utilisateur
        const { data: user, error } = await db
            .from('users')
            .select('*')
            .eq('email', email.toLowerCase())
            .single();

        // Pour des raisons de sécurité, on affiche toujours le même message
        // même si l'email n'existe pas
        const successMessage = 'Si un compte existe avec cet email, vous recevrez un lien de réinitialisation dans quelques minutes.';

        if (error || !user) {
            return res.render('forgot-password', {
                error: null,
                success: successMessage
            });
        }

        // Vérifier que le compte est actif
        if (!user.is_active) {
            return res.render('forgot-password', {
                error: null,
                success: successMessage
            });
        }

        // Générer le token de réinitialisation
        const resetToken = generateResetToken();
        const resetTokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 heures

        // Enregistrer le token dans la base de données
        await db
            .from('users')
            .update({
                reset_token: resetToken,
                reset_token_expires: resetTokenExpires.toISOString()
            })
            .eq('id', user.id);

        // Envoyer l'email
        const emailResult = await sendPasswordResetEmail(user, resetToken);

        if (!emailResult.success) {
            console.error('Erreur envoi email réinitialisation:', emailResult.error);
            return res.render('forgot-password', {
                error: 'Erreur lors de l\'envoi de l\'email. Veuillez réessayer ou contacter l\'administrateur.',
                success: null
            });
        }

        res.render('forgot-password', {
            error: null,
            success: successMessage
        });

    } catch (error) {
        console.error('Erreur forgot password:', error);
        res.render('forgot-password', {
            error: 'Une erreur est survenue. Veuillez réessayer.',
            success: null
        });
    }
});

/**
 * GET /reset-password - Page de réinitialisation du mot de passe
 */
router.get('/reset-password', async (req, res) => {
    try {
        const { token } = req.query;

        if (!token) {
            return res.redirect('/login?error=' + encodeURIComponent('Token manquant'));
        }

        // Vérifier que le token existe et n'est pas expiré
        const { data: user, error } = await db
            .from('users')
            .select('*')
            .eq('reset_token', token)
            .single();

        if (error || !user) {
            return res.redirect('/login?error=' + encodeURIComponent('Token invalide ou expiré'));
        }

        // Vérifier l'expiration du token
        if (user.reset_token_expires && new Date(user.reset_token_expires) < new Date()) {
            return res.redirect('/login?error=' + encodeURIComponent('Token expiré. Contactez l\'administrateur.'));
        }

        res.render('reset-password', {
            token,
            user,
            error: null
        });
    } catch (error) {
        console.error('Erreur reset password:', error);
        res.redirect('/login?error=' + encodeURIComponent('Erreur lors du chargement de la page'));
    }
});

/**
 * POST /reset-password - Traitement de la réinitialisation du mot de passe
 */
router.post('/reset-password', async (req, res) => {
    try {
        const { token, password, password_confirm } = req.body;

        if (!token || !password || !password_confirm) {
            return res.render('reset-password', {
                token,
                error: 'Tous les champs sont requis'
            });
        }

        if (password !== password_confirm) {
            return res.render('reset-password', {
                token,
                error: 'Les mots de passe ne correspondent pas'
            });
        }

        if (password.length < 8) {
            return res.render('reset-password', {
                token,
                error: 'Le mot de passe doit contenir au moins 8 caractères'
            });
        }

        // Vérifier le token
        const { data: user, error } = await db
            .from('users')
            .select('*')
            .eq('reset_token', token)
            .single();

        if (error || !user) {
            return res.redirect('/login?error=' + encodeURIComponent('Token invalide'));
        }

        // Vérifier l'expiration
        if (user.reset_token_expires && new Date(user.reset_token_expires) < new Date()) {
            return res.redirect('/login?error=' + encodeURIComponent('Token expiré'));
        }

        // Hasher le nouveau mot de passe
        const hashedPassword = await bcrypt.hash(password, 10);

        // Mettre à jour le mot de passe et supprimer le token
        await db
            .from('users')
            .update({
                password: hashedPassword,
                reset_token: null,
                reset_token_expires: null
            })
            .eq('id', user.id);

        res.redirect('/login?success=' + encodeURIComponent('Mot de passe créé avec succès ! Vous pouvez maintenant vous connecter.'));
    } catch (error) {
        console.error('Erreur reset password:', error);
        res.render('reset-password', {
            token: req.body.token,
            error: 'Erreur lors de la réinitialisation du mot de passe'
        });
    }
});

/**
 * GET /mentions-legales - Page des mentions légales
 */
router.get('/mentions-legales', (req, res) => {
    const user = req.session.user || { prenom: 'Visiteur', nom: '', role: 'visiteur' };
    res.render('pages/mentions-legales', { user });
});

/**
 * GET /politique-confidentialite - Page de la politique de confidentialité
 */
router.get('/politique-confidentialite', (req, res) => {
    const user = req.session.user || { prenom: 'Visiteur', nom: '', role: 'visiteur' };
    res.render('pages/politique-confidentialite', { user });
});

module.exports = router;
