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

// Bootstrap Icons helper — base64 img tag pour compatibilité email (Gmail, Outlook web, Apple Mail)
function icon(name, color = '#1f2937', size = 16) {
    const icons = {
        'book': '<path d="M1 2.828c.885-.37 2.154-.769 3.388-.893 1.33-.134 2.458.063 3.112.752v9.746c-.935-.53-2.12-.603-3.213-.493-1.18.12-2.37.461-3.287.811V2.828zm7.5-.141c.654-.689 1.782-.886 3.112-.752 1.234.124 2.503.523 3.388.893v9.923c-.918-.35-2.107-.692-3.287-.81-1.094-.111-2.278-.039-3.213.492V2.687zM8 1.783C7.015.936 5.587.81 4.287.94c-1.514.153-3.042.672-3.994 1.105A.5.5 0 0 0 0 2.5v11a.5.5 0 0 0 .707.455c.882-.4 2.303-.881 3.68-1.02 1.409-.142 2.59.087 3.223.877a.5.5 0 0 0 .78 0c.633-.79 1.814-1.019 3.222-.877 1.378.139 2.8.62 3.681 1.02A.5.5 0 0 0 16 13.5v-11a.5.5 0 0 0-.293-.455c-.952-.433-2.48-.952-3.994-1.105C10.413.809 8.985.936 8 1.783z"/>',
        'person': '<path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm2-3a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm4 8c0 1-1 1-1 1H3s-1 0-1-1 1-4 6-4 6 3 6 4Zm-1-.004c-.001-.246-.154-.986-.832-1.664C11.516 10.68 10.289 10 8 10s-3.516.68-4.168 1.332C3.154 12.01 3.002 12.75 3 12.996z"/>',
        'calendar3': '<path d="M14 0H2a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V2a2 2 0 0 0-2-2zM1 3.857C1 3.384 1.448 3 2 3h12c.552 0 1 .384 1 .857v10.286c0 .473-.448.857-1 .857H2c-.552 0-1-.384-1-.857V3.857z"/><path d="M6.5 7a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm3 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm3 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-9 3a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm3 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm3 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm3 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-9 3a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm3 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm3 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"/>',
        'clock': '<path d="M8 3.5a.5.5 0 0 0-1 0V9a.5.5 0 0 0 .252.434l3.5 2a.5.5 0 0 0 .496-.868L8 8.71V3.5z"/><path d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16zm7-8A7 7 0 1 1 1 8a7 7 0 0 1 14 0z"/>',
        'envelope': '<path d="M0 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V4Zm2-1a1 1 0 0 0-1 1v.217l7 4.2 7-4.2V4a1 1 0 0 0-1-1H2Zm13 2.383-4.708 2.825L15 11.105V5.383Zm-.034 6.876-5.64-3.471L8 9.583l-1.326-.795-5.64 3.47A1 1 0 0 0 2 13h12a1 1 0 0 0 .966-.741ZM1 11.105l4.708-2.897L1 5.383v5.722Z"/>',
        'shield-lock': '<path d="M5.338 1.59a61.44 61.44 0 0 0-2.837.856.481.481 0 0 0-.328.39c-.554 4.157.726 7.19 2.253 9.188a10.725 10.725 0 0 0 2.287 2.233c.346.244.652.42.893.533.12.057.218.095.293.118a.55.55 0 0 0 .101.025.615.615 0 0 0 .1-.025c.076-.023.174-.061.294-.118.24-.113.547-.29.893-.533a10.726 10.726 0 0 0 2.287-2.233c1.527-1.997 2.807-5.031 2.253-9.188a.48.48 0 0 0-.328-.39c-.651-.213-1.75-.56-2.837-.855C9.552 1.29 8.531 1.067 8 1.067c-.53 0-1.552.223-2.662.524zM5.072.56C6.157.265 7.31 0 8 0s1.843.265 2.928.56c1.11.3 2.229.655 2.887.87a1.54 1.54 0 0 1 1.044 1.262c.596 4.477-.787 7.795-2.465 9.99a11.775 11.775 0 0 1-2.517 2.453 7.159 7.159 0 0 1-1.048.625c-.28.132-.581.24-.829.24s-.548-.108-.829-.24a7.158 7.158 0 0 1-1.048-.625 11.777 11.777 0 0 1-2.517-2.453C1.928 10.487.545 7.169 1.141 2.692A1.54 1.54 0 0 1 2.185 1.43 62.456 62.456 0 0 1 5.072.56z"/><path d="M9.5 6.5a1.5 1.5 0 0 1-1 1.415l.385 1.99a.5.5 0 0 1-.491.595h-.788a.5.5 0 0 1-.49-.595l.384-1.99A1.5 1.5 0 1 1 9.5 6.5z"/>',
        'link': '<path d="M6.354 5.5H4a3 3 0 0 0 0 6h3a3 3 0 0 0 2.83-4H9c-.086 0-.17.01-.25.031A2 2 0 0 1 7 9H4a2 2 0 1 1 0-4h1.535c.218-.376.495-.714.82-1z"/><path d="M9 5a3 3 0 0 0-2.83 4h1.098A2 2 0 0 1 9 7h3a2 2 0 1 1 0 4h-1.535a4.02 4.02 0 0 1-.82 1H12a3 3 0 1 0 0-6H9z"/>',
        'file-text': '<path d="M5 4a.5.5 0 0 0 0 1h6a.5.5 0 0 0 0-1H5zm-.5 2.5A.5.5 0 0 1 5 6h6a.5.5 0 0 1 0 1H5a.5.5 0 0 1-.5-.5zM5 8a.5.5 0 0 0 0 1h6a.5.5 0 0 0 0-1H5zm0 2a.5.5 0 0 0 0 1h3a.5.5 0 0 0 0-1H5z"/><path d="M9.5 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V4.5L9.5 0zm0 1v2A1.5 1.5 0 0 0 11 4.5h2V14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1h5.5z"/>',
        'mortarboard': '<path d="M8.211 2.047a.5.5 0 0 0-.422 0l-7.5 3.5a.5.5 0 0 0 .025.917l7.5 3a.5.5 0 0 0 .372 0L14 7.14V13a1 1 0 0 0-1 1v2h3v-2a1 1 0 0 0-1-1V6.739l.686-.275a.5.5 0 0 0 .025-.917l-7.5-3.5ZM8 8.46 1.758 5.965 8 3.052l6.242 2.913L8 8.46Z"/><path d="M4.176 9.032a.5.5 0 0 0-.656.327l-.5 1.7a.5.5 0 0 0 .294.605l4.5 1.8a.5.5 0 0 0 .372 0l4.5-1.8a.5.5 0 0 0 .294-.605l-.5-1.7a.5.5 0 0 0-.656-.327L8 10.466 4.176 9.032Zm-.068 1.873.22-.748 3.496 1.311a.5.5 0 0 0 .352 0l3.496-1.311.22.748L8 12.46l-3.892-1.556Z"/>',
        'telephone': '<path d="M3.654 1.328a.678.678 0 0 0-1.015-.063L1.605 2.3c-.483.484-.661 1.169-.45 1.77a17.568 17.568 0 0 0 4.168 6.608 17.569 17.569 0 0 0 6.608 4.168c.601.211 1.286.033 1.77-.45l1.034-1.034a.678.678 0 0 0-.063-1.015l-2.307-1.794a.678.678 0 0 0-.58-.122l-2.19.547a1.745 1.745 0 0 1-1.657-.459L5.482 8.062a1.745 1.745 0 0 1-.46-1.657l.548-2.19a.678.678 0 0 0-.122-.58L3.654 1.328zM1.884.511a1.745 1.745 0 0 1 2.612.163L6.29 2.98c.329.423.445.974.315 1.494l-.547 2.19a.678.678 0 0 0 .178.643l2.457 2.457a.678.678 0 0 0 .644.178l2.189-.547a1.745 1.745 0 0 1 1.494.315l2.306 1.794c.829.645.905 1.87.163 2.611l-1.034 1.034c-.74.74-1.846 1.065-2.877.702a18.634 18.634 0 0 1-7.01-4.42 18.634 18.634 0 0 1-4.42-7.009c-.362-1.03-.037-2.137.703-2.877L1.885.511z"/>',
        'paperclip': '<path d="M4.5 3a2.5 2.5 0 0 1 5 0v9a1.5 1.5 0 0 1-3 0V5a.5.5 0 0 1 1 0v7a.5.5 0 0 0 1 0V3a1.5 1.5 0 1 0-3 0v9a2.5 2.5 0 0 0 5 0V5a.5.5 0 0 1 1 0v7a3.5 3.5 0 1 1-7 0V3z"/>',
        'people': '<path d="M15 14s1 0 1-1-1-4-5-4-5 3-5 4 1 1 1 1h8Zm-7.978-1A.261.261 0 0 1 7 12.996c.001-.264.167-1.03.76-1.72C8.312 10.629 9.282 10 11 10c1.717 0 2.687.63 3.24 1.276.593.69.758 1.457.76 1.72l-.008.002-.014.002H7.022ZM11 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm3-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM6.936 9.28a5.88 5.88 0 0 0-1.23-.247A7.35 7.35 0 0 0 5 9c-4 0-5 3-5 4 0 .667.333 1 1 1h4.216A2.238 2.238 0 0 1 5 13c0-1.01.377-2.042 1.09-2.904.243-.294.526-.569.846-.816ZM4.92 10A5.493 5.493 0 0 0 4 13H1c0-.26.164-1.03.76-1.724.545-.636 1.492-1.256 3.16-1.275ZM1.5 5.5a3 3 0 1 1 6 0 3 3 0 0 1-6 0Zm3-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/>',
        'check-circle': '<path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/><path d="M10.97 4.97a.235.235 0 0 0-.02.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-1.071-1.05z"/>',
        'exclamation-triangle': '<path d="M7.938 2.016A.13.13 0 0 1 8.002 2a.13.13 0 0 1 .063.016.146.146 0 0 1 .054.057l6.857 11.667c.036.06.035.124.002.183a.163.163 0 0 1-.054.06.116.116 0 0 1-.066.017H1.146a.115.115 0 0 1-.066-.017.163.163 0 0 1-.054-.06.176.176 0 0 1 .002-.183L7.884 2.073a.147.147 0 0 1 .054-.057zm1.044-.45a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566z"/><path d="M7.002 12a1 1 0 1 1 2 0 1 1 0 0 1-2 0zM7.1 5.995a.905.905 0 1 1 1.8 0l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995z"/>',
        'clipboard': '<path d="M4 1.5H3a2 2 0 0 0-2 2V14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3.5a2 2 0 0 0-2-2h-1v1h1a1 1 0 0 1 1 1V14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1h1v-1z"/><path d="M9.5 1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-3a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h3zm-3-1A1.5 1.5 0 0 0 5 1.5h-.5A1.5 1.5 0 0 0 3 3v.5h10V3a1.5 1.5 0 0 0-1.5-1.5H11A1.5 1.5 0 0 0 9.5 0h-3z"/>',
        'chat-dots': '<path d="M5 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm4 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0zm3 1a1 1 0 1 0 0-2 1 1 0 0 0 0 2z"/><path d="m2.165 15.803.02-.004c1.83-.363 2.948-.842 3.468-1.105A9.06 9.06 0 0 0 8 15c4.418 0 8-3.134 8-7s-3.582-7-8-7-8 3.134-8 7c0 1.76.743 3.37 1.97 4.6a10.437 10.437 0 0 1-.524 2.318l-.003.011a10.722 10.722 0 0 1-.244.637c-.079.186.074.394.273.362a21.673 21.673 0 0 0 .693-.125zm.8-3.108a1 1 0 0 0-.287-.801C1.618 10.83 1 9.468 1 8c0-3.192 3.004-6 7-6s7 2.808 7 6c0 3.193-3.004 6-7 6a8.06 8.06 0 0 1-2.088-.272 1 1 0 0 0-.711.074c-.387.196-1.24.57-2.634.893a10.97 10.97 0 0 0 .398-2z"/>',
        'lightbulb': '<path d="M2 6a6 6 0 1 1 10.174 4.31c-.203.196-.359.4-.453.619l-.762 1.769A.5.5 0 0 1 10.5 13a.5.5 0 0 1 0 1 .5.5 0 0 1 0 1l-.224.447a1 1 0 0 1-.894.553H6.618a1 1 0 0 1-.894-.553L5.5 15a.5.5 0 0 1 0-1 .5.5 0 0 1 0-1 .5.5 0 0 1-.46-.302l-.761-1.77a1.964 1.964 0 0 0-.453-.618A5.984 5.984 0 0 1 2 6zm6-5a5 5 0 0 0-3.479 8.592c.263.254.514.564.676.941L5.83 12h4.342l.632-1.467c.162-.377.413-.687.676-.941A5 5 0 0 0 8 1z"/>',
        'file-earmark': '<path d="M14 4.5V14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2h5.5L14 4.5zm-3 0A1.5 1.5 0 0 1 9.5 3V1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4.5h-2z"/>',
        'award': '<path d="M9.669.864 8 0 6.331.864l-1.858.282-.842 1.68-1.337 1.32L2.6 6l-.306 1.854 1.337 1.32.842 1.68 1.858.282L8 12l1.669-.864 1.858-.282.842-1.68 1.337-1.32L13.4 6l.306-1.854-1.337-1.32-.842-1.68L9.669.864zm1.196 1.193.684 1.365 1.086 1.072L12.387 6l.248 1.506-1.086 1.072-.684 1.365-1.51.229L8 10.874l-1.355-.702-1.51-.229-.684-1.365-1.086-1.072L3.614 6l-.25-1.506 1.087-1.072.684-1.365 1.51-.229L8 1.126l1.356.702 1.509.229z"/><path d="M4 11.794V16l4-1 4 1v-4.206l-2.018.306L8 13.126 6.018 12.1 4 11.794z"/>',
        'info-circle': '<path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/><path d="m8.93 6.588-2.29.287-.082.38.45.083c.294.07.352.176.288.469l-.738 3.468c-.194.897.105 1.319.808 1.319.545 0 1.178-.252 1.465-.598l.088-.416c-.2.176-.492.246-.686.246-.275 0-.375-.193-.304-.533L8.93 6.588zM9 4.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"/>',
    };
    return '';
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
                                        &copy; ${new Date().getFullYear()} Capdeveo. Tous droits réservés.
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
            <h3 style="margin: 0 0 10px 0; color: #1e40af; font-size: 16px;">${icon('envelope', '#1e40af')} Votre identifiant</h3>
            <p style="margin: 0; color: #374151;"><strong>Email :</strong> ${user.email}</p>
        </div>

        <h3 style="margin: 30px 0 15px 0; color: #1f2937; font-size: 18px;">${icon('shield-lock', '#1f2937', 18)} Création de votre mot de passe</h3>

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
            <p style="margin: 15px 0 0 0; font-size: 14px; color: #92400e;">${icon('exclamation-triangle', '#92400e')} <strong>Important :</strong> Changez ce mot de passe dès votre première connexion pour sécuriser votre compte.</p>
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
                ${icon('exclamation-triangle', '#92400e')} <strong>Attention :</strong> Si vous n'avez pas demandé cette réinitialisation, veuillez ignorer cet email. Votre mot de passe actuel restera inchangé.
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
            <h3 style="margin: 0 0 15px 0; color: #1e40af; font-size: 17px;">${icon('clipboard', '#1e40af', 17)} ${sujet}</h3>

            <div style="background: #dbeafe; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0; font-weight: 600; color: #1e40af;">${icon('chat-dots', '#1e40af')} Réponse de l'administration :</p>
                <p style="margin: 0; white-space: pre-wrap; color: #374151; line-height: 1.6;">${message}</p>
            </div>
        </div>

        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0; font-size: 14px; color: #92400e;">
                ${icon('lightbulb', '#92400e')} <strong>Astuce :</strong> Vous pouvez continuer la conversation directement depuis votre espace "Besoin d'aide".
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
        // date peut être une string ISO ou un objet {date, heure_debut, ...}
        const dateStr = typeof date === 'object' && date !== null && date.date ? date.date : date;
        return new Date(dateStr).toLocaleDateString('fr-FR', {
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
            <p style="margin: 0 0 10px 0;"><strong>${icon('calendar3', '#1f2937')} Vos dates de formation :</strong></p>
            <ul style="margin: 0 0 10px 0; padding-left: 20px;">
                ${datesArray.map(dateItem => `<li style="margin: 5px 0;">${formatDate(dateItem)}</li>`).join('')}
                ${joursRestants > 0 ? `<li style="margin: 5px 0; color: #f59e0b; font-weight: 600;">+ ${joursRestants} jour${joursRestants > 1 ? 's' : ''} à définir</li>` : ''}
            </ul>
        `;
    } else if (dateDebut) {
        datesHTML = `
            <p style="margin: 0 0 10px 0;"><strong>${icon('calendar3', '#1f2937')} Date de début :</strong> ${formatDate(dateDebut)}</p>
            ${dateFin ? `<p style="margin: 0 0 10px 0;"><strong>${icon('calendar3', '#1f2937')} Date de fin :</strong> ${formatDate(dateFin)}</p>` : ''}
        `;
    } else {
        datesHTML = `<p style="margin: 0 0 10px 0; color: #f59e0b;"><strong>${icon('calendar3', '#f59e0b')} Dates :</strong> À définir (${nombreJoursTotal} jour${nombreJoursTotal > 1 ? 's' : ''})</p>`;
    }

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${stagiaire.prenom} ${stagiaire.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Vous avez été inscrit(e) à une nouvelle formation ! Nous sommes ravis de vous accompagner dans votre parcours d'apprentissage.</p>

        <div style="background: #f9fafb; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #2563eb;">
            <h3 style="margin: 0 0 15px 0; color: #1e40af; font-size: 18px;">${icon('book', '#1e40af', 18)} ${formation.nom}</h3>
            ${formation.description ? `<p style="margin: 0 0 20px 0; color: #374151; line-height: 1.6;">${formation.description}</p>` : ''}

            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>${icon('person', '#1f2937')} Formateur :</strong> ${formateur.prenom} ${formateur.nom}</p>
                ${datesHTML}
                ${formation.duree_heures ? `<p style="margin: 0;"><strong>${icon('clock', '#1f2937')} Durée :</strong> ${formation.duree_heures} heures</p>` : ''}
            </div>
        </div>

        ${lienMeeting ? `
        <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #1e40af;">${icon('link', '#1e40af')} Lien de formation :</p>
            <a href="${lienMeeting}" style="word-break: break-all; color: #2563eb; text-decoration: underline;">${lienMeeting}</a>
        </div>
        ` : ''}

        ${notes ? `
        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #92400e;">${icon('file-text', '#92400e')} Notes importantes :</p>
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
        // date peut être une string ISO ou un objet {date, heure_debut, ...}
        const dateStr = typeof date === 'object' && date !== null && date.date ? date.date : date;
        return new Date(dateStr).toLocaleDateString('fr-FR', {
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
            <p style="margin: 0 0 10px 0;"><strong>${icon('calendar3', '#1f2937')} Dates de formation :</strong></p>
            <ul style="margin: 0 0 10px 0; padding-left: 20px;">
                ${datesArray.map(dateItem => `<li style="margin: 5px 0;">${formatDate(dateItem)}</li>`).join('')}
                ${joursRestants > 0 ? `<li style="margin: 5px 0; color: #f59e0b; font-weight: 600;">+ ${joursRestants} jour${joursRestants > 1 ? 's' : ''} à définir</li>` : ''}
            </ul>
        `;
    } else if (dateDebut) {
        datesHTML = `
            <p style="margin: 0 0 10px 0;"><strong>${icon('calendar3', '#1f2937')} Date de début :</strong> ${formatDate(dateDebut)}</p>
            ${dateFin ? `<p style="margin: 0 0 10px 0;"><strong>${icon('calendar3', '#1f2937')} Date de fin :</strong> ${formatDate(dateFin)}</p>` : ''}
        `;
    } else {
        datesHTML = `<p style="margin: 0 0 10px 0; color: #f59e0b;"><strong>${icon('calendar3', '#f59e0b')} Dates :</strong> À définir (${nombreJoursTotal} jour${nombreJoursTotal > 1 ? 's' : ''})</p>`;
    }

    const content = `
        <p style="margin: 0 0 20px 0; font-size: 16px;">Bonjour <strong>${formateur.prenom} ${formateur.nom}</strong>,</p>

        <p style="margin: 0 0 25px 0;">Un nouveau stagiaire a été inscrit à votre formation. Voici les détails de l'inscription.</p>

        <div style="background: #f0fdf4; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #10b981;">
            <h3 style="margin: 0 0 15px 0; color: #059669; font-size: 18px;">${icon('mortarboard', '#059669', 18)} ${stagiaire.prenom} ${stagiaire.nom}</h3>

            <div style="background: white; padding: 20px; border-radius: 6px; margin-bottom: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>${icon('envelope', '#1f2937')} Email :</strong> ${stagiaire.email}</p>
                ${stagiaire.telephone ? `<p style="margin: 0;"><strong>${icon('telephone', '#1f2937')} Téléphone :</strong> ${stagiaire.telephone}</p>` : ''}
            </div>

            <div style="padding-top: 15px; border-top: 1px solid #d1fae5;">
                <h4 style="margin: 0 0 15px 0; color: #1e40af; font-size: 16px;">${icon('book', '#1e40af')} Formation : ${formation.nom}</h4>
                ${formation.description ? `<p style="margin: 0 0 15px 0; color: #374151; line-height: 1.6;">${formation.description}</p>` : ''}
                ${datesHTML}
                ${formation.duree_heures ? `<p style="margin: 0;"><strong>${icon('clock', '#1f2937')} Durée :</strong> ${formation.duree_heures} heures</p>` : ''}
            </div>
        </div>

        ${lienMeeting ? `
        <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #1e40af;">${icon('link', '#1e40af')} Lien de formation :</p>
            <a href="${lienMeeting}" style="word-break: break-all; color: #2563eb; text-decoration: underline;">${lienMeeting}</a>
        </div>
        ` : ''}

        ${notes ? `
        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0 0 10px 0; font-weight: 600; color: #92400e;">${icon('file-text', '#92400e')} Notes de l'administration :</p>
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
            <h3 style="margin: 0 0 15px 0; color: #1e40af; font-size: 18px;">${icon('file-earmark', '#1e40af', 18)} ${support.titre}</h3>
            ${support.description ? `<p style="margin: 0 0 20px 0; color: #374151; line-height: 1.6;">${support.description}</p>` : ''}

            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>${icon('book', '#1f2937')} Formation :</strong> ${formation.nom}</p>
                <p style="margin: 0;"><strong>${icon('paperclip', '#1f2937')} Type :</strong> ${support.type}</p>
            </div>
        </div>

        <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0; font-size: 14px; color: #1e40af;">
                ${icon('lightbulb', '#1e40af')} <strong>Astuce :</strong> Vous pouvez accéder à tous vos supports de formation à tout moment depuis votre espace personnel.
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
            <h3 style="margin: 0 0 15px 0; color: #059669; font-size: 18px;">${icon('file-earmark', '#059669', 18)} ${support.titre}</h3>
            ${support.description ? `<p style="margin: 0 0 20px 0; color: #374151; line-height: 1.6;">${support.description}</p>` : ''}

            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>${icon('book', '#1f2937')} Formation :</strong> ${formation.nom}</p>
                <p style="margin: 0 0 10px 0;"><strong>${icon('paperclip', '#1f2937')} Type :</strong> ${support.type}</p>
                <p style="margin: 0;"><strong>${icon('people', '#1f2937')} Stagiaires notifiés :</strong> ${nbStagiaires}</p>
            </div>
        </div>

        <div style="background: #d1fae5; padding: 20px; border-radius: 8px; margin: 25px 0;">
            <p style="margin: 0; font-size: 14px; color: #065f46;">
                ${icon('check-circle', '#065f46')} <strong>Notification automatique :</strong> Tous les stagiaires inscrits à cette formation ont été notifiés par email.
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

        <p style="margin: 0 0 25px 0;">Toutes nos félicitations ! Votre diplôme est disponible.</p>

        <div style="background: #f0fdf4; padding: 25px; border-radius: 8px; margin: 25px 0; border-left: 4px solid #10b981;">
            <h3 style="margin: 0 0 15px 0; color: #059669; font-size: 18px;">${icon('award', '#059669', 18)} ${formationNom}</h3>
            <div style="background: white; padding: 20px; border-radius: 6px; margin-top: 15px;">
                <p style="margin: 0 0 10px 0;"><strong>N° diplôme :</strong> ${numeroDiplome}</p>
                <p style="margin: 0;"><strong>${icon('calendar3', '#1f2937')} Date de délivrance :</strong> ${new Date().toLocaleDateString('fr-FR')}</p>
            </div>
        </div>

        <p style="margin: 0 0 25px 0;">Vous pouvez consulter et télécharger votre diplôme depuis votre espace personnel.</p>

        <div style="text-align: center; margin: 35px 0 20px 0;">
            <a href="${dashboardLink}" style="display: inline-block; padding: 14px 32px; background: #10b981; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px;">
                Voir mon diplôme
            </a>
        </div>
    `;

    const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: email,
        subject: `Votre diplôme est disponible - ${formationNom}`,
        html: getEmailTemplate('Votre diplôme est disponible', content, 'Cet email a été envoyé automatiquement, merci de ne pas y répondre.')
    };

    try {
        await transporter.sendMail(mailOptions);
        console.log('✅ Email diplôme envoyé à:', email);
        return { success: true };
    } catch (error) {
        console.error('❌ Erreur email diplôme:', error);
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
