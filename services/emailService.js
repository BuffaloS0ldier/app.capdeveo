const nodemailer = require('nodemailer');
const crypto = require('crypto');

const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: process.env.EMAIL_PORT,
    secure: false,
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASSWORD
    }
});

transporter.verify((error) => {
    if (error) {
        console.error('❌ Erreur configuration email:', error.message);
    } else {
        console.log('✅ Service d\'email prêt!');
    }
});

function generateResetToken() {
    return crypto.randomBytes(32).toString('hex');
}

// Template HTML de base pour tous les emails avec le logo Capdeveo
function getEmailTemplate(title, content, footerText = '') {
    return `
        <!DOCTYPE html>
        <html lang="fr">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>${title}</title>
        </head>
        <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f3f4f6;">
            <table role="presentation" style="width: 100%; border-collapse: collapse; background-color: #f3f4f6;">
                <tr>
                    <td align="center" style="padding: 40px 20px;">
                        <table role="presentation" style="max-width: 600px; width: 100%; border-collapse: collapse; background-color: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
                            <!-- En-tête avec logo -->
                            <tr>
                                <td style="background: linear-gradient(135deg, #1e3a8a 0%, #1e40af 50%, #2563eb 100%); padding: 40px 30px; text-align: center;">
                                    <img src="https://capdeveo.fr/wp-content/uploads/2025/02/Logo%20Blanc.png" alt="Capdeveo" style="max-width: 200px; height: auto; margin-bottom: 20px;">
                                    <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 600; letter-spacing: -0.5px;">${title}</h1>
                                </td>
                            </tr>

                            <!-- Contenu principal -->
                            <tr>
                                <td style="padding: 40px 30px; color: #1f2937; line-height: 1.6; font-size: 15px;">
                                    ${content}
                                </td>
                            </tr>

                            <!-- Pied de page -->
                            <tr>
                                <td style="background-color: #f9fafb; padding: 30px; text-align: center; border-top: 1px solid #e5e7eb;">
                                    <p style="margin: 0 0 10px 0; color: #6b7280; font-size: 13px;">
                                        <strong>Capdeveo</strong> - Votre plateforme de formation professionnelle
                                    </p>
                                    ${footerText ? `<p style="margin: 10px 0; color: #9ca3af; font-size: 12px;">${footerText}</p>` : ''}
                                    <p style="margin: 10px 0 0 0; color: #9ca3af; font-size: 12px;">
                                        © ${new Date().getFullYear()} Capdeveo. Tous droits réservés.
                                    </p>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
            </table>
        </body>
        </html>
    `;
}

async function sendWelcomeEmail(user, temporaryPassword, resetToken) {
    const resetLink = `${process.env.APP_URL}/reset-password?token=${resetToken}`;

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${user.prenom} ${user.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Votre compte a été créé avec succès ! Nous sommes ravis de vous accueillir sur notre plateforme de formation.</p>

        <div style="background: #f9fafb; padding: 20px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #2563eb;">
            <h3 style="margin: 0 0 10px 0; color: #1e40af; font-size: 16px;">📧 Votre identifiant</h3>
            <p style="margin: 0; color: #374151;"><strong>Email :</strong> ${user.email}</p>
        </div>

        <h3 style="margin: 30px 0 15px 0; color: #1f2937; font-size: 18px;">🔐 Création de votre mot de passe</h3>

        <div style="background: #dbeafe; padding: 25px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0 0 15px 0; font-size: 15px;"><strong>Option 1 : Créer votre propre mot de passe (recommandé)</strong></p>
            <p style="margin: 0 0 20px 0; color: #374151;">Cliquez sur le bouton ci-dessous pour définir un mot de passe sécurisé :</p>
            <div style="text-align: center; margin: 25px 0;">
                <a href="${resetLink}" style="display: inline-block; padding: 14px 32px; background: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                    Créer mon mot de passe
                </a>
            </div>
            <p style="margin: 15px 0 0 0; font-size: 13px; color: #6b7280; text-align: center;">Ce lien est valide pendant 24 heures.</p>
        </div>

        <div style="background: #fef3c7; padding: 25px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0 0 15px 0; font-size: 15px;"><strong>Option 2 : Utiliser le mot de passe temporaire</strong></p>
            <div style="background: white; padding: 15px; border-radius: 6px; margin: 15px 0;">
                <p style="margin: 0; color: #374151;"><strong>Mot de passe temporaire :</strong></p>
                <p style="margin: 10px 0 0 0;"><code style="background: #f3f4f6; padding: 8px 12px; border-radius: 4px; font-size: 14px; color: #1f2937;">${temporaryPassword}</code></p>
            </div>
            <p style="margin: 15px 0 0 0; font-size: 14px; color: #92400e;">⚠️ Important : Changez ce mot de passe dès votre première connexion pour sécuriser votre compte.</p>
        </div>

        <div style="text-align: center; margin: 35px 0 20px 0;">
            <a href="${process.env.APP_URL}/login" style="display: inline-block; padding: 14px 32px; background: #1e40af; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Se connecter à Capdeveo
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: user.email,
        subject: 'Bienvenue sur Capdeveo - Créez votre mot de passe',
        html: getEmailTemplate('Bienvenue sur Capdeveo', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Email envoyé à:', user.email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email:', error);
        return { success: false, error: error.message };
    }
}

async function sendPasswordResetEmail(user, resetToken) {
    const resetLink = `${process.env.APP_URL}/reset-password?token=${resetToken}`;

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${user.prenom} ${user.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Nous avons reçu une demande de réinitialisation de mot de passe pour votre compte Capdeveo.</p>

        <div style="background: #dbeafe; padding: 25px; border-radius: 8px; margin: 25px 0; text-align: center;">
            <p style="margin: 0 0 20px 0; color: #374151;">Cliquez sur le bouton ci-dessous pour créer un nouveau mot de passe :</p>
            <a href="${resetLink}" style="display: inline-block; padding: 14px 32px; background: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Réinitialiser mon mot de passe
            </a>
            <p style="margin: 20px 0 0 0; font-size: 13px; color: #6b7280;">Ce lien est valide pendant 24 heures.</p>
        </div>

        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0; font-size: 14px; color: #92400e;">
                <strong>⚠️ Attention :</strong> Si vous n'avez pas demandé cette réinitialisation, veuillez ignorer cet email. Votre mot de passe actuel restera inchangé.
            </p>
        </div>

        <p style="margin: 25px 0 0 0; font-size: 14px; color: #6b7280;">
            Si le bouton ne fonctionne pas, copiez et collez ce lien dans votre navigateur :<br>
            <span style="color: #2563eb; word-break: break-all;">${resetLink}</span>
        </p>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: user.email,
        subject: 'Réinitialisation de votre mot de passe - Capdeveo',
        html: getEmailTemplate('Réinitialisation de mot de passe', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
}

async function sendTicketResponseEmail(email, prenom, sujet, message) {
    const ticketLink = `${process.env.APP_URL}/stagiaire/aide`;

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${prenom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Vous avez reçu une nouvelle réponse à votre demande d'assistance.</p>

        <div style="background: #f9fafb; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #2563eb;">
            <h3 style="margin: 0 0 15px 0; color: #1e40af; font-size: 17px;">📋 ${sujet}</h3>

            <div style="background: #dbeafe; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0; font-weight: 600; color: #1e40af;">💬 Réponse de l'administration :</p>
                <p style="margin: 0; white-space: pre-wrap; color: #374151; line-height: 1.6;">${message}</p>
            </div>
        </div>

        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0; font-size: 14px; color: #92400e;">
                💡 <strong>Astuce :</strong> Vous pouvez continuer la conversation directement depuis votre espace "Besoin d'aide".
            </p>
        </div>

        <div style="text-align: center; margin-top: 30px;">
            <a href="${ticketLink}" style="display: inline-block; padding: 14px 32px; background: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Voir la conversation complète
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: email,
        subject: `Nouvelle réponse à votre ticket - ${sujet}`,
        html: getEmailTemplate('Nouvelle réponse à votre ticket', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Email de notification ticket envoyé à:', email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email ticket:', error);
        return { success: false, error: error.message };
    }
}

async function sendFormationAssignmentEmailToStagiaire(stagiaire, formation, formateur, dateDebut, dateFin, lienMeeting, notes, useMultipleDates = false, datesArray = null, nombreJoursPlanifies = 0, nombreJoursTotal = 0) {
    const dashboardLink = `${process.env.APP_URL}/stagiaire/dashboard`;
    const formatDate = (date) => {
        return new Date(date).toLocaleDateString('fr-FR', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    };

    // Générer l'affichage des dates
    let datesHTML = '';
    if (useMultipleDates && datesArray && datesArray.length > 0) {
        const joursRestants = nombreJoursTotal - nombreJoursPlanifies;
        datesHTML = `
            <p style="margin: 0 0 10px 0;"><strong>📅 Vos dates de formation :</strong></p>
            <ul style="margin: 0 0 10px 0; padding-left: 20px;">
                ${datesArray.map(date => `<li style="margin: 5px 0;">${formatDate(date)}</li>`).join('')}
                ${joursRestants > 0 ? `<li style="margin: 5px 0; color: #f59e0b; font-weight: 600;">+ ${joursRestants} jour${joursRestants > 1 ? 's' : ''} à définir</li>` : ''}
            </ul>
        `;
    } else if (dateDebut) {
        datesHTML = `
            <p style="margin: 0 0 10px 0;"><strong>📅 Date de début :</strong> ${formatDate(dateDebut)}</p>
            ${dateFin ? `<p style="margin: 0 0 10px 0;"><strong>📅 Date de fin :</strong> ${formatDate(dateFin)}</p>` : ''}
        `;
    } else {
        datesHTML = `<p style="margin: 0 0 10px 0; color: #f59e0b;"><strong>📅 Dates :</strong> À définir (${nombreJoursTotal} jour${nombreJoursTotal > 1 ? 's' : ''})</p>`;
    }

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${stagiaire.prenom} ${stagiaire.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Vous avez été inscrit(e) à une nouvelle formation ! Nous sommes ravis de vous accompagner dans votre parcours d'apprentissage.</p>

        <div style="background: #f9fafb; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #2563eb;">
            <h3 style="margin: 0 0 15px 0; color: #1e40af; font-size: 18px;">📚 ${formation.nom}</h3>
            ${formation.description ? `<p style="margin: 0 0 20px 0; color: #374151; line-height: 1.6;">${formation.description}</p>` : ''}

            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>👨‍🏫 Formateur :</strong> ${formateur.prenom} ${formateur.nom}</p>
                ${datesHTML}
                ${formation.duree_heures ? `<p style="margin: 0;"><strong>⏱️ Durée :</strong> ${formation.duree_heures} heures</p>` : ''}
            </div>
        </div>

        ${lienMeeting ? `
        <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #1e40af;">🔗 Lien de formation :</p>
            <a href="${lienMeeting}" style="word-break: break-all; color: #2563eb; text-decoration: underline;">${lienMeeting}</a>
        </div>
        ` : ''}

        ${notes ? `
        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #92400e;">📝 Notes importantes :</p>
            <p style="margin: 0; white-space: pre-wrap; color: #78350f; line-height: 1.6;">${notes}</p>
        </div>
        ` : ''}

        <div style="text-align: center; margin: 35px 0 20px 0;">
            <a href="${dashboardLink}" style="display: inline-block; padding: 14px 32px; background: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Accéder à mes formations
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: stagiaire.email,
        subject: `Nouvelle formation assignée - ${formation.nom}`,
        html: getEmailTemplate('Nouvelle formation assignée', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Email d\'assignation envoyé au stagiaire:', stagiaire.email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email stagiaire:', error);
        return { success: false, error: error.message };
    }
}

async function sendFormationAssignmentEmailToFormateur(formateur, stagiaire, formation, dateDebut, dateFin, lienMeeting, notes, useMultipleDates = false, datesArray = null, nombreJoursPlanifies = 0, nombreJoursTotal = 0) {
    const dashboardLink = `${process.env.APP_URL}/formateur/dashboard`;
    const formatDate = (date) => {
        return new Date(date).toLocaleDateString('fr-FR', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    };

    // Générer l'affichage des dates
    let datesHTML = '';
    if (useMultipleDates && datesArray && datesArray.length > 0) {
        const joursRestants = nombreJoursTotal - nombreJoursPlanifies;
        datesHTML = `
            <p style="margin: 0 0 10px 0;"><strong>📅 Dates de formation :</strong></p>
            <ul style="margin: 0 0 10px 0; padding-left: 20px;">
                ${datesArray.map(date => `<li style="margin: 5px 0;">${formatDate(date)}</li>`).join('')}
                ${joursRestants > 0 ? `<li style="margin: 5px 0; color: #f59e0b; font-weight: 600;">+ ${joursRestants} jour${joursRestants > 1 ? 's' : ''} à définir</li>` : ''}
            </ul>
        `;
    } else if (dateDebut) {
        datesHTML = `
            <p style="margin: 0 0 10px 0;"><strong>📅 Date de début :</strong> ${formatDate(dateDebut)}</p>
            ${dateFin ? `<p style="margin: 0 0 10px 0;"><strong>📅 Date de fin :</strong> ${formatDate(dateFin)}</p>` : ''}
        `;
    } else {
        datesHTML = `<p style="margin: 0 0 10px 0; color: #f59e0b;"><strong>📅 Dates :</strong> À définir (${nombreJoursTotal} jour${nombreJoursTotal > 1 ? 's' : ''})</p>`;
    }

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${formateur.prenom} ${formateur.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Un nouveau stagiaire a été inscrit à votre formation. Voici les détails de l'inscription.</p>

        <div style="background: #f0fdf4; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #10b981;">
            <h3 style="margin: 0 0 15px 0; color: #059669; font-size: 18px;">🎓 ${stagiaire.prenom} ${stagiaire.nom}</h3>

            <div style="background: white; padding: 20px; border-radius: 6px; margin-bottom: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>📧 Email :</strong> ${stagiaire.email}</p>
                ${stagiaire.telephone ? `<p style="margin: 0;"><strong>📞 Téléphone :</strong> ${stagiaire.telephone}</p>` : ''}
            </div>

            <div style="padding-top: 15px; border-top: 1px solid #d1fae5;">
                <h4 style="margin: 0 0 15px 0; color: #1e40af; font-size: 16px;">📚 Formation : ${formation.nom}</h4>
                ${formation.description ? `<p style="margin: 0 0 15px 0; color: #374151; line-height: 1.6;">${formation.description}</p>` : ''}
                ${datesHTML}
                ${formation.duree_heures ? `<p style="margin: 0;"><strong>⏱️ Durée :</strong> ${formation.duree_heures} heures</p>` : ''}
            </div>
        </div>

        ${lienMeeting ? `
        <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #1e40af;">🔗 Lien de formation :</p>
            <a href="${lienMeeting}" style="word-break: break-all; color: #2563eb; text-decoration: underline;">${lienMeeting}</a>
        </div>
        ` : ''}

        ${notes ? `
        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #92400e;">📝 Notes de l'administration :</p>
            <p style="margin: 0; white-space: pre-wrap; color: #78350f; line-height: 1.6;">${notes}</p>
        </div>
        ` : ''}

        <div style="text-align: center; margin: 35px 0 20px 0;">
            <a href="${dashboardLink}" style="display: inline-block; padding: 14px 32px; background: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Gérer mes stagiaires
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: formateur.email,
        subject: `Nouveau stagiaire assigné - ${formation.nom}`,
        html: getEmailTemplate('Nouveau stagiaire assigné', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Email d\'assignation envoyé au formateur:', formateur.email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email formateur:', error);
        return { success: false, error: error.message };
    }
}

async function sendNewSupportNotificationToStagiaire(stagiaire, support, formation) {
    const supportLink = `${process.env.APP_URL}/stagiaire/support`;

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${stagiaire.prenom} ${stagiaire.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Un nouveau support de formation est maintenant disponible pour vous aider dans votre apprentissage !</p>

        <div style="background: #f9fafb; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #2563eb;">
            <h3 style="margin: 0 0 15px 0; color: #1e40af; font-size: 18px;">📄 ${support.titre}</h3>
            ${support.description ? `<p style="margin: 0 0 20px 0; color: #374151; line-height: 1.6;">${support.description}</p>` : ''}

            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>📚 Formation :</strong> ${formation.nom}</p>
                <p style="margin: 0;"><strong>📎 Type :</strong> ${support.type}</p>
            </div>
        </div>

        <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0; font-size: 14px; color: #1e40af;">
                <strong>💡 Astuce :</strong> Vous pouvez accéder à tous vos supports de formation à tout moment depuis votre espace personnel.
            </p>
        </div>

        <div style="text-align: center; margin-top: 30px;">
            <a href="${supportLink}" style="display: inline-block; padding: 14px 32px; background: #2563eb; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Accéder aux supports
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: stagiaire.email,
        subject: `Nouveau support disponible - ${formation.nom}`,
        html: getEmailTemplate('Nouveau support disponible', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Notification de nouveau support envoyée au stagiaire:', stagiaire.email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email notification support stagiaire:', error);
        return { success: false, error: error.message };
    }
}

async function sendNewSupportNotificationToFormateur(formateur, support, formation, nbStagiaires) {
    const supportLink = `${process.env.APP_URL}/formateur/supports`;

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${formateur.prenom} ${formateur.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Un nouveau support de formation a été ajouté à votre formation par l'administration.</p>

        <div style="background: #f0fdf4; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #10b981;">
            <h3 style="margin: 0 0 15px 0; color: #059669; font-size: 18px;">📄 ${support.titre}</h3>
            ${support.description ? `<p style="margin: 0 0 20px 0; color: #374151; line-height: 1.6;">${support.description}</p>` : ''}

            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>📚 Formation :</strong> ${formation.nom}</p>
                <p style="margin: 0 0 10px 0;"><strong>📎 Type :</strong> ${support.type}</p>
                <p style="margin: 0;"><strong>👥 Stagiaires notifiés :</strong> ${nbStagiaires}</p>
            </div>
        </div>

        <div style="background: #d1fae5; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0; font-size: 14px; color: #065f46;">
                <strong>✅ Notification automatique :</strong> Tous les stagiaires inscrits à cette formation ont été notifiés par email.
            </p>
        </div>

        <div style="text-align: center; margin-top: 30px;">
            <a href="${supportLink}" style="display: inline-block; padding: 14px 32px; background: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Gérer mes supports
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: formateur.email,
        subject: `Support ajouté à votre formation - ${formation.nom}`,
        html: getEmailTemplate('Support ajouté à votre formation', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Notification de nouveau support envoyée au formateur:', formateur.email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email notification support formateur:', error);
        return { success: false, error: error.message };
    }
}

async function sendDiplomeEmail(email, prenom, nom, formationNom, numeroDiplome) {
    const dashboardLink = `${process.env.APP_URL}/stagiaire/dashboard`;

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${prenom} ${nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Toutes nos felicitations ! Votre diplome est disponible.</p>

        <div style="background: #f0fdf4; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #10b981;">
            <h3 style="margin: 0 0 15px 0; color: #059669; font-size: 18px;">🎓 ${formationNom}</h3>
            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>N° diplome :</strong> ${numeroDiplome}</p>
                <p style="margin: 0;"><strong>Date de delivrance :</strong> ${new Date().toLocaleDateString('fr-FR')}</p>
            </div>
        </div>

        <p style="margin: 0 0 25px 0;">Vous pouvez consulter et telecharger votre diplome depuis votre espace personnel.</p>

        <div style="text-align: center; margin: 35px 0 20px 0;">
            <a href="${dashboardLink}" style="display: inline-block; padding: 14px 32px; background: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Voir mon diplome
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: email,
        subject: `Votre diplome est disponible - ${formationNom}`,
        html: getEmailTemplate('Votre diplome est disponible', content, 'Cet email a ete envoye automatiquement, merci de ne pas y repondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Email diplome envoye a:', email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email diplome:', error);
        return { success: false, error: error.message };
    }
}

module.exports = {
    sendWelcomeEmail,
    sendPasswordResetEmail,
    sendTicketResponseEmail,
    sendFormationAssignmentEmailToStagiaire,
    sendFormationAssignmentEmailToFormateur,
    sendNewSupportNotificationToStagiaire,
    sendNewSupportNotificationToFormateur,
    sendDiplomeEmail,
    generateResetToken
};
