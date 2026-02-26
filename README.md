# 🎓 Capdeveo - Plateforme de Gestion de Formation

Plateforme web complète pour gérer formations, stagiaires et formateurs avec PostgreSQL.

## 📋 Fonctionnalités

### 👨‍💼 Espace Admin
- Dashboard avec statistiques
- Gestion des stagiaires (CRUD complet)
- Gestion des formateurs (CRUD complet)
- Gestion des formations
- Assignation stagiaire ↔ formation ↔ formateur
- Gestion des supports de formation
- Envoi automatique d'emails de bienvenue

### 👨‍🏫 Espace Formateur
- Dashboard personnalisé
- Liste des stagiaires assignés
- Calendrier des formations (FullCalendar)
- Gestion des objectifs pédagogiques
- Évaluations des acquis
- Accès aux informations de contact

### 🎓 Espace Stagiaire
- Dashboard avec formations en cours
- Suivi de progression
- Calendrier personnel
- Accès aux supports de formation
- Génération de certificats
- Liens de visioconférence

## 🚀 Installation

### 1. Prérequis
- Node.js 18+
- PostgreSQL 16+
- Serveur SMTP (Gmail recommandé)

### 2. Cloner et installer
```bash
cd /www/wwwroot/app.capdeveo.fr
npm install
```

### 3. Configuration PostgreSQL

**Créer la base de données :**
```bash
# Créer l'utilisateur
sudo -u postgres psql -c "CREATE USER capdeveo_user WITH PASSWORD 'capdeveo2024';"

# Créer la base de données
sudo -u postgres psql -c "CREATE DATABASE capdeveo OWNER capdeveo_user;"

# Importer le schéma
sudo -u postgres psql -d capdeveo -f database/schema_complet.sql

# Donner les permissions
sudo -u postgres psql -d capdeveo -c "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO capdeveo_user;"
sudo -u postgres psql -d capdeveo -c "GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO capdeveo_user;"
```

### 4. Configuration .env

Créez un fichier `.env` à la racine :

```env
# Configuration Serveur
NODE_ENV=production
PORT=3011
SESSION_SECRET=votre-secret-super-securise

# Configuration PostgreSQL
DATABASE_URL=postgresql://capdeveo_user:capdeveo2024@localhost:5432/capdeveo

# Configuration Email (Gmail SMTP)
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USER=votre-email@gmail.com
EMAIL_PASSWORD=votre-mot-de-passe-app
EMAIL_FROM=Capdeveo <noreply@capdeveo.fr>

# URL de l'application
APP_URL=http://app.capdeveo.fr:3011
```

### 5. Créer le premier administrateur

```bash
node scripts/create-admin.js
```

Identifiants par défaut :
- **Email**: `admin@capdeveo.fr`
- **Mot de passe**: `admin123`

⚠️ **Changez le mot de passe après la première connexion !**

### 6. Démarrage

**Mode développement :**
```bash
npm run dev
```

**Mode production (PM2) :**
```bash
pm2 start app.js --name capdeveo-app
pm2 save
```

## 📁 Structure du projet

```
capdeveo/
├── config/
│   ├── postgres.js          # Connexion PostgreSQL
│   └── db.js                # Wrapper API database
├── database/
│   └── schema_complet.sql   # Schéma complet BDD
├── middleware/
│   └── auth.js              # Authentification & autorisations
├── routes/
│   ├── auth.js              # Routes login/logout
│   ├── admin.js             # Routes admin
│   ├── formateur.js         # Routes formateur
│   └── stagiaire.js         # Routes stagiaire
├── scripts/
│   └── create-admin.js      # Script création admin
├── services/
│   └── emailService.js      # Envoi d'emails
├── utils/
│   └── objectifsDb.js       # Utilitaires objectifs pédagogiques
├── views/
│   ├── partials/            # Header & Footer
│   ├── admin/               # Vues admin
│   ├── formateur/           # Vues formateur
│   ├── stagiaire/           # Vues stagiaire
│   ├── login.ejs            # Page connexion
│   └── error.ejs            # Page erreur
├── public/
│   └── css/
│       └── style.css        # Styles CSS
├── app.js                   # Point d'entrée
├── package.json
└── README.md
```

## 🗄️ Schéma Base de Données

**Tables principales :**
- `users` - Utilisateurs (admin, formateur, stagiaire)
- `formations` - Catalogue de formations
- `modules` - Modules de formation
- `seances` - Séances planifiées
- `inscriptions` - Inscriptions des stagiaires
- `objectifs_pedagogiques` - Objectifs pédagogiques
- `evaluations_acquis` - Évaluations des stagiaires
- `emargements` - Feuilles d'émargement
- `diplomes` - Attestations et diplômes
- `supports` - Documents pédagogiques

## 🔐 Rôles et Permissions

- **Admin** : Accès total à toutes les fonctionnalités
- **Formateur** : Gestion de ses stagiaires, formations et évaluations
- **Stagiaire** : Consultation de ses formations et supports

## 📧 Configuration Email (Gmail)

1. Activer la validation en 2 étapes
2. Générer un mot de passe d'application
3. Utiliser ce mot de passe dans `.env`

[Guide complet](https://support.google.com/accounts/answer/185833)

## 🛠️ Commandes PM2

```bash
pm2 status                  # Statut
pm2 restart capdeveo-app    # Redémarrer
pm2 logs capdeveo-app       # Logs
pm2 stop capdeveo-app       # Arrêter
pm2 save                    # Sauvegarder la config
```

## 🐛 Dépannage

**Erreur connexion PostgreSQL :**
```bash
# Vérifier que PostgreSQL fonctionne
systemctl status postgresql

# Tester la connexion
psql -U capdeveo_user -d capdeveo

# Vérifier DATABASE_URL dans .env
```

**Emails non envoyés :**
- Vérifier identifiants SMTP dans `.env`
- Vérifier que le mot de passe d'application est correct
- Vérifier les logs : `pm2 logs capdeveo-app`

**Erreur 404 sur les pages :**
- Vérifier que toutes les vues sont présentes dans `/views`
- Redémarrer l'application : `pm2 restart capdeveo-app`

## 📝 Migration depuis Supabase

✅ **Migration effectuée le 13/11/2025**

Cette application utilisait Supabase et a été migrée vers PostgreSQL local :
- ❌ `config/supabase.js` → ✅ `config/db.js`
- ❌ Package `@supabase/supabase-js` → Désinstallé
- ❌ Fichiers Supabase → Supprimés

Le wrapper `config/db.js` imite l'API Supabase pour faciliter la transition.

## 📞 Support

Pour toute question : contact@capdeveo.fr

## 📄 Licence

Propriétaire - Capdeveo © 2025
