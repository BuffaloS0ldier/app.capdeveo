require('dotenv').config();
const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const cookieParser = require('cookie-parser');
const path = require('path');

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const formateurRoutes = require('./routes/formateur');
const stagiaireRoutes = require('./routes/stagiaire');
const apiRoutes = require('./routes/api');
const { logAction } = require('./middleware/logger');

const app = express();

app.set('trust proxy', 1);

const PORT = process.env.PORT || 3011;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// CORS pour permettre à admin.capdeveo.fr d'accéder à l'API
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use(session({
    secret: process.env.SESSION_SECRET || 'capdeveo-secret-key',
    resave: false,
    saveUninitialized: true,
    proxy: true,
    cookie: { 
        secure: false,
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000,
        sameSite: 'lax'
    }
}));

app.use((req, res, next) => {
    res.locals.user = req.session.user || null;
    res.locals.currentPath = req.path;
    next();
});

// Middleware de logs pour enregistrer les actions
app.use(logAction);

app.use('/', authRoutes);
app.use('/admin', adminRoutes);
app.use('/formateur', formateurRoutes);
app.use('/stagiaire', stagiaireRoutes);
app.use('/api', apiRoutes);

app.get('/', (req, res) => {
    if (req.session.user) {
        switch(req.session.user.role) {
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
                res.redirect('/login');
        }
    } else {
        res.redirect('/login');
    }
});

app.use((req, res) => {
    res.status(404).render('error', { 
        error: 'Page non trouvée',
        message: 'La page que vous recherchez n\'existe pas.'
    });
});

app.use((err, req, res, next) => {
    console.error('=== ERREUR 500 ===');
    console.error('URL:', req.method, req.originalUrl);
    console.error('User:', req.session?.user?.email || 'non connecté');
    console.error('Message:', err.message);
    console.error('Stack:', err.stack);
    console.error('==================');
    res.status(500).render('error', {
        error: 'Erreur serveur',
        message: 'Une erreur est survenue.'
    });
});

app.listen(PORT, () => {
    console.log('🚀 Serveur Capdeveo démarré sur le port ' + PORT);
    console.log('📍 URL: http://localhost:' + PORT);
    console.log('🌍 Environnement: ' + (process.env.NODE_ENV || 'development'));
});

module.exports = app;
