const nodemailer = require('nodemailer');

const DEFAULT_ADMIN_EMAIL = 'rushirakhe0020@gmail.com';
const TASKMATRIX_APP_URL = (process.env.CLIENT_URL || 'https://task-matrix-seven.vercel.app').replace(/\/$/, '');

const escapeHtml = (value = '') =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const formatINR = (amount) =>
    new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
    }).format(Number.isFinite(Number(amount)) ? Number(amount) : 0);

const getAdminNotifyEmails = () => {
    const raw = process.env.ADMIN_NOTIFY_EMAIL || DEFAULT_ADMIN_EMAIL;
    const parsed = raw
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
    return parsed.length > 0 ? parsed : [DEFAULT_ADMIN_EMAIL];
};

const getMailConfig = () => {
    const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
    const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
    const smtpHost = process.env.SMTP_HOST;
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const resendApiKey = process.env.RESEND_API_KEY;
    const fromEmail =
        process.env.EMAIL_FROM ||
        smtpUser ||
        DEFAULT_ADMIN_EMAIL;

    return { smtpUser, smtpPass, smtpHost, smtpPort, resendApiKey, fromEmail };
};

const createTransporter = (cfg) => {
    if (!cfg.smtpUser || !cfg.smtpPass) return null;

    if (cfg.smtpHost) {
        return nodemailer.createTransport({
            host: cfg.smtpHost,
            port: cfg.smtpPort,
            secure: cfg.smtpPort === 465,
            auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
            connectionTimeout: 8000,
            greetingTimeout: 8000,
            socketTimeout: 10000,
        });
    }

    return nodemailer.createTransport({
        service: 'gmail',
        auth: { user: cfg.smtpUser, pass: cfg.smtpPass },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
    });
};

const sendViaResend = async ({ apiKey, from, to, subject, html, text }) => {
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to, subject, html, text }),
    });
    if (!res.ok) {
        const bodyText = await res.text();
        throw new Error(`Resend HTTP ${res.status}: ${bodyText}`);
    }
};

const buildHtmlTemplate = ({ receipt, projectId, isTeamEmail }) => {
    const invoiceNo = `INV-${receipt.referenceCode}`;
    const devBadges = (receipt.selectedDevelopers || [])
        .map((d, i) => `${escapeHtml(d.name)}${i === 0 ? ' (Lead)' : ''}`)
        .join(', ');

    const leadStudent = receipt.studentGroup?.[0] || {};
    const leadStudentName = escapeHtml(leadStudent.name || 'Student Team');
    const groupCount = receipt.studentGroup?.length || 1;

    const academicLine = [
        receipt.academicDetails?.collegeName,
        receipt.academicDetails?.branch,
        receipt.academicDetails?.academicYear,
    ]
        .filter(Boolean)
        .map(escapeHtml)
        .join(' &bull; ');

    const studentRows = (receipt.studentGroup || [])
        .map(
            (s, i) => `
            <tr>
                <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;">${i + 1}. ${escapeHtml(s.name)}</td>
                <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#475569;">${escapeHtml(s.email)}</td>
                <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#475569;">${escapeHtml(s.phone)}</td>
            </tr>`
        )
        .join('');

    const projectLink = `${TASKMATRIX_APP_URL}/projects/${projectId}`;

    const heroSection = isTeamEmail
        ? `
            <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:14px;padding:18px 20px;margin-bottom:22px;">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:1.2px;color:#15803d;margin-bottom:6px;">
                    New Registration Alert
                </div>
                <h2 style="margin:0 0 8px;font-size:19px;color:#0f172a;">
                    New Registration Happened! 🎉
                </h2>
                <p style="margin:0 0 14px;font-size:13px;color:#334155;line-height:1.55;">
                    <strong>${leadStudentName}</strong> (${groupCount} student${groupCount > 1 ? 's' : ''}) just registered
                    <strong>${escapeHtml(receipt.projectTitle)}</strong> and generated invoice
                    <strong>${escapeHtml(invoiceNo)}</strong>.
                </p>
                <div style="font-size:12px;color:#1e293b;margin-bottom:14px;">
                    <strong>Lead Contact:</strong> ${escapeHtml(leadStudent.phone || '-')} &bull; ${escapeHtml(leadStudent.email || '-')}
                </div>
                <a href="${escapeHtml(projectLink)}" style="display:inline-block;background:#121212;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:10px;font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;">
                    Open Project in TaskMatrix &rarr;
                </a>
            </div>
          `
        : `
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:18px 20px;margin-bottom:22px;">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:1.2px;color:#059669;margin-bottom:6px;">
                    Registration Confirmed &bull; Welcome Onboard
                </div>
                <h2 style="margin:0 0 8px;font-size:20px;color:#0f172a;">
                    Thank You for Choosing R TECH SOLUTIONS, ${leadStudentName}! 🚀
                </h2>
                <p style="margin:0 0 14px;font-size:13px;color:#334155;line-height:1.6;">
                    Awesome choice! Your project <strong>${escapeHtml(receipt.projectTitle)}</strong> is officially registered
                    and invoice <strong>${escapeHtml(invoiceNo)}</strong> has been generated. Our team
                    (<strong>${devBadges}</strong>) has already received your brief and is excited to build this with you!
                </p>
                <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;font-size:12px;color:#334155;line-height:1.65;">
                    <div style="font-weight:800;text-transform:uppercase;letter-spacing:0.8px;color:#0f172a;font-size:11px;margin-bottom:6px;">
                        What Happens Next
                    </div>
                    <div><strong>1. Technical Review:</strong> Your assigned developer(s) are reviewing your abstract and expected outcome.</div>
                    <div><strong>2. WhatsApp Group Sync:</strong> Share your invoice PDF in the project WhatsApp group or ping <strong>+91 7264002076</strong> to kick off milestones.</div>
                    <div><strong>3. Milestone Demos &amp; Delivery:</strong> Track progress through working demos until final handover &amp; balance settlement.</div>
                </div>
            </div>
          `;

    return `
    <div style="font-family:'Segoe UI',Arial,sans-serif;background:#f8fafc;padding:24px;color:#0f172a;">
        <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e2e8f0;">
            <div style="background:#121212;color:#ffffff;padding:24px 28px;">
                <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:700;">
                    ${isTeamEmail ? 'TaskMatrix Alert &bull; New Project Registration' : 'Welcome to R TECH SOLUTIONS &bull; Official Invoice'}
                </div>
                <h1 style="margin:6px 0 4px;font-size:22px;font-weight:800;letter-spacing:0.5px;">R TECH SOLUTIONS</h1>
                <p style="margin:0;font-size:12px;color:#cbd5e1;">
                    Solapur, Maharashtra &bull; CEO &amp; Manager: Rushikesh Rakhe &bull; Contact: +91 7264002076
                </p>
                <div style="margin-top:14px;display:inline-block;background:rgba(255,255,255,0.12);padding:6px 12px;border-radius:999px;font-size:12px;font-weight:700;">
                    Invoice No: ${escapeHtml(invoiceNo)}
                </div>
            </div>

            <div style="padding:24px 28px;">
                ${heroSection}

                <h3 style="margin:0 0 8px;font-size:16px;color:#0f172a;">${escapeHtml(receipt.projectTitle)}</h3>
                <p style="margin:0 0 14px;font-size:13px;color:#475569;">
                    <strong>Domain:</strong> ${escapeHtml(receipt.category || 'Other')}
                    ${receipt.techStack ? ` &bull; <strong>Tech:</strong> ${escapeHtml(receipt.techStack)}` : ''}
                    ${receipt.deadline ? ` &bull; <strong>Deadline:</strong> ${escapeHtml(new Date(receipt.deadline).toLocaleDateString('en-IN'))}` : ''}
                </p>
                <p style="margin:0 0 12px;font-size:13px;color:#334155;">
                    <strong>Assigned Developer(s):</strong> ${devBadges}
                </p>
                ${academicLine ? `<p style="margin:0 0 18px;font-size:13px;color:#334155;"><strong>Academic Info:</strong> ${academicLine}</p>` : ''}

                <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:20px;">
                    <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:1px;color:#64748b;margin-bottom:10px;">
                        Payment &amp; Cost Summary
                    </div>
                    <table style="width:100%;border-collapse:collapse;font-size:13px;">
                        <tr>
                            <td style="padding:4px 0;color:#475569;">Total Project Cost</td>
                            <td style="padding:4px 0;text-align:right;font-weight:700;">${escapeHtml(formatINR(receipt.totalCost))}</td>
                        </tr>
                        <tr>
                            <td style="padding:4px 0;color:#475569;">Advance Paid (${escapeHtml(receipt.paymentDetails?.mode || 'Pending')}${receipt.paymentDetails?.transactionId ? ` &bull; Ref: ${escapeHtml(receipt.paymentDetails.transactionId)}` : ''})</td>
                            <td style="padding:4px 0;text-align:right;font-weight:700;color:#059669;">- ${escapeHtml(formatINR(receipt.advancePaid))}</td>
                        </tr>
                        <tr>
                            <td style="padding:10px 0 0;border-top:1px solid #cbd5e1;font-weight:800;color:#0f172a;font-size:15px;">Remaining Balance</td>
                            <td style="padding:10px 0 0;border-top:1px solid #cbd5e1;text-align:right;font-weight:800;color:#e11d48;font-size:15px;">${escapeHtml(formatINR(receipt.remainingAmount))}</td>
                        </tr>
                    </table>
                </div>

                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:1px;color:#64748b;margin-bottom:8px;">
                    Student Group (${groupCount})
                </div>
                <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:20px;">
                    <thead>
                        <tr style="background:#f1f5f9;text-align:left;">
                            <th style="padding:8px 12px;font-size:11px;color:#475569;">Name</th>
                            <th style="padding:8px 12px;font-size:11px;color:#475569;">Email</th>
                            <th style="padding:8px 12px;font-size:11px;color:#475569;">Phone</th>
                        </tr>
                    </thead>
                    <tbody>${studentRows}</tbody>
                </table>

                <div style="font-size:13px;color:#334155;line-height:1.6;margin-bottom:14px;">
                    <strong>Abstract:</strong><br/>
                    ${escapeHtml(receipt.description).replace(/\n/g, '<br/>')}
                </div>
                ${
                    receipt.expectedOutcome
                        ? `<div style="font-size:13px;color:#334155;line-height:1.6;margin-bottom:18px;">
                            <strong>Expected Outcome:</strong><br/>
                            ${escapeHtml(receipt.expectedOutcome).replace(/\n/g, '<br/>')}
                           </div>`
                        : ''
                }

                ${
                    isTeamEmail
                        ? `<div style="margin-top:20px;">
                            <a href="${escapeHtml(projectLink)}" style="display:inline-block;background:#121212;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;">
                                Manage Project in TaskMatrix
                            </a>
                           </div>`
                        : `<div style="margin-top:16px;padding:14px 16px;background:#121212;border-radius:12px;font-size:12px;color:#e2e8f0;line-height:1.6;">
                            <strong style="color:#ffffff;">Thank you again for trusting R TECH SOLUTIONS!</strong><br/>
                            Questions or updates? Call or WhatsApp CEO &amp; Manager <strong>Rushikesh Rakhe</strong> at <strong style="color:#ffffff;">+91 7264002076</strong>.
                           </div>`
                }
            </div>
        </div>
    </div>`;
};

const buildPlainText = ({ receipt, projectId, isTeamEmail }) => {
    const invoiceNo = `INV-${receipt.referenceCode}`;
    const devs = (receipt.selectedDevelopers || []).map((d) => d.name).join(', ');
    const leadStudent = receipt.studentGroup?.[0] || {};
    const students = (receipt.studentGroup || [])
        .map((s, i) => `${i + 1}. ${s.name} (${s.email}, ${s.phone})`)
        .join('\n');

    const intro = isTeamEmail
        ? `NEW REGISTRATION HAPPENED! ${leadStudent.name || 'A student group'} just registered "${receipt.projectTitle}" (${invoiceNo}).`
        : `Thank you for registering with R TECH SOLUTIONS, ${leadStudent.name || 'Student'}! Your project "${receipt.projectTitle}" (${invoiceNo}) is officially confirmed and assigned to ${devs}.`;

    return [
        `R TECH SOLUTIONS — Solapur, Maharashtra | CEO & Manager: Rushikesh Rakhe | +91 7264002076`,
        '',
        intro,
        '',
        `Invoice No: ${invoiceNo}`,
        `Project: ${receipt.projectTitle}`,
        `Developer(s): ${devs}`,
        `Total Cost: ${formatINR(receipt.totalCost)}`,
        `Advance Paid: ${formatINR(receipt.advancePaid)} (${receipt.paymentDetails?.mode || 'Pending'})`,
        `Remaining Balance: ${formatINR(receipt.remainingAmount)}`,
        '',
        'Group Members:',
        students,
        '',
        `Abstract: ${receipt.description}`,
        receipt.expectedOutcome ? `Expected Outcome: ${receipt.expectedOutcome}` : '',
        isTeamEmail
            ? `Open in TaskMatrix: ${TASKMATRIX_APP_URL}/projects/${projectId}`
            : `Next Step: Share your invoice in our WhatsApp group or contact +91 7264002076 for milestone kickoff.`,
    ]
        .filter(Boolean)
        .join('\n');
};

exports.sendIntakeNotificationEmails = async ({ project, receipt, developerEmails = [] }) => {
    const cfg = getMailConfig();
    const transporter = createTransporter(cfg);

    if (!transporter && !cfg.resendApiKey) {
        return {
            configured: false,
            teamNotified: [],
            studentsNotified: [],
            message: 'Email SMTP/API credentials are not configured yet on the backend.',
        };
    }

    const teamRecipientSet = new Set(
        [...getAdminNotifyEmails(), ...developerEmails]
            .map((e) => String(e || '').trim().toLowerCase())
            .filter(Boolean)
    );
    const studentRecipientSet = new Set(
        (receipt.studentGroup || [])
            .map((s) => String(s.email || '').trim().toLowerCase())
            .filter(Boolean)
    );

    const teamRecipients = [...teamRecipientSet];
    const studentRecipients = [...studentRecipientSet];

    const invoiceNo = `INV-${receipt.referenceCode}`;
    const leadFirstName = String(receipt.studentGroup?.[0]?.name || 'Team').trim().split(/\s+/)[0];
    const results = {
        configured: true,
        teamNotified: [],
        studentsNotified: [],
        errors: [],
    };

    const sendMail = async ({ to, subject, html, text }) => {
        if (transporter) {
            await transporter.sendMail({
                from: `"R TECH SOLUTIONS" <${cfg.fromEmail}>`,
                to: to.join(', '),
                subject,
                html,
                text,
            });
        } else {
            await sendViaResend({
                apiKey: cfg.resendApiKey,
                from: `R TECH SOLUTIONS <${cfg.fromEmail}>`,
                to,
                subject,
                html,
                text,
            });
        }
    };

    if (teamRecipients.length > 0) {
        try {
            await sendMail({
                to: teamRecipients,
                subject: `New Registration Alert! ${receipt.projectTitle} (${invoiceNo}) — R TECH SOLUTIONS`,
                html: buildHtmlTemplate({ receipt, projectId: project._id, isTeamEmail: true }),
                text: buildPlainText({ receipt, projectId: project._id, isTeamEmail: true }),
            });
            results.teamNotified = teamRecipients;
        } catch (err) {
            console.error('TEAM EMAIL ERROR:', err.message);
            results.errors.push(`Team email failed: ${err.message}`);
        }
    }

    if (studentRecipients.length > 0) {
        try {
            await sendMail({
                to: studentRecipients,
                subject: `Thank You ${leadFirstName}! Your Project is Registered with R TECH SOLUTIONS (${invoiceNo})`,
                html: buildHtmlTemplate({ receipt, projectId: project._id, isTeamEmail: false }),
                text: buildPlainText({ receipt, projectId: project._id, isTeamEmail: false }),
            });
            results.studentsNotified = studentRecipients;
        } catch (err) {
            console.error('STUDENT EMAIL ERROR:', err.message);
            results.errors.push(`Student email failed: ${err.message}`);
        }
    }

    return results;
};
