const nodemailer = require('nodemailer');

const DEFAULT_ADMIN_EMAIL = 'rushirakhe0020@gmail.com';
const TASKMATRIX_APP_URL = (process.env.CLIENT_URL || 'https://task-matrix-seven.vercel.app').replace(/\/$/, '');
const STUDENT_PORTAL_URL = (process.env.STUDENT_PORTAL_URL || 'https://rtechstudentportal.online').replace(/\/$/, '');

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

const sendViaResend = async ({ apiKey, from, to, subject, html, text, replyTo, attachments = [] }) => {
    const payload = {
        from,
        to,
        subject,
        html,
        text,
    };
    if (replyTo) {
        payload.reply_to = replyTo;
    }
    if (attachments.length > 0) {
        payload.attachments = attachments.map((att) => ({
            filename: att.filename,
            content: Buffer.isBuffer(att.content) ? att.content.toString('base64') : att.content,
        }));
    }

    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });
    if (!res.ok) {
        const bodyText = await res.text();
        throw new Error(`Resend HTTP ${res.status}: ${bodyText}`);
    }
};

const createMailDispatcher = () => {
    const cfg = getMailConfig();
    const transporter = createTransporter(cfg);

    if (!transporter && !cfg.resendApiKey) {
        return { configured: false, send: null };
    }

    const send = async ({ to, subject, html, text, replyTo, attachments = [] }) => {
        const recipients = Array.isArray(to) ? to : [to];
        if (transporter) {
            await transporter.sendMail({
                from: `"R TECH SOLUTIONS" <${cfg.fromEmail}>`,
                to: recipients.join(', '),
                subject,
                html,
                text,
                ...(replyTo ? { replyTo } : {}),
                ...(attachments.length > 0
                    ? {
                          attachments: attachments.map((att) => ({
                              filename: att.filename,
                              content: att.content,
                              contentType: att.contentType,
                          })),
                      }
                    : {}),
            });
        } else {
            await sendViaResend({
                apiKey: cfg.resendApiKey,
                from: `R TECH SOLUTIONS <${cfg.fromEmail}>`,
                to: recipients,
                subject,
                html,
                text,
                replyTo,
                attachments,
            });
        }
    };

    return { configured: true, send };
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
        receipt.academicDetails?.hodName ? `HOD: ${receipt.academicDetails.hodName}` : '',
        receipt.academicDetails?.guideName ? `Guide: ${receipt.academicDetails.guideName}` : '',
    ]
        .filter(Boolean)
        .map(escapeHtml)
        .join(' &bull; ');

    const studentRows = (receipt.studentGroup || [])
        .map(
            (s, i) => `
            <tr>
                <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#0f172a;">${i + 1}. ${escapeHtml(s.name)}</td>
                <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#475569;">${escapeHtml(s.prn || '-')} / ${escapeHtml(s.rollNo || '-')}</td>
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
                    <div><strong>3. Live Student Portal:</strong> Sign in anytime at <a href="${escapeHtml(STUDENT_PORTAL_URL)}" style="color:#0f766e;font-weight:700;">R Tech Student Portal</a> using your Email ID, Phone Number, and Email OTP to track progress &amp; send instructions.</div>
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
                            <th style="padding:8px 12px;font-size:11px;color:#475569;">PRN / Roll No</th>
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
        .map((s, i) => `${i + 1}. ${s.name} (PRN: ${s.prn || '-'}, Roll: ${s.rollNo || '-'}, ${s.email}, ${s.phone})`)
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
        receipt.academicDetails?.hodName ? `HOD Name: ${receipt.academicDetails.hodName}` : '',
        receipt.academicDetails?.guideName ? `Project Guide: ${receipt.academicDetails.guideName}` : '',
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
    const dispatcher = createMailDispatcher();

    if (!dispatcher.configured) {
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

    if (teamRecipients.length > 0) {
        try {
            await dispatcher.send({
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
            await dispatcher.send({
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

exports.sendStudentOtpEmail = async ({
    email,
    studentName,
    projectTitle,
    referenceCode,
    otp,
    purpose = 'login',
}) => {
    const dispatcher = createMailDispatcher();
    if (!dispatcher.configured) {
        return { configured: false, sent: false };
    }

    const isRegister = purpose === 'register';
    const headerTag = isRegister
        ? 'R TECH SOLUTIONS &bull; Project Registration Verification'
        : 'R TECH SOLUTIONS &bull; Student Portal Login';
    const leadCopy = isRegister
        ? `Use this one-time verification code to verify your email and register your project <strong>${escapeHtml(projectTitle)}</strong>:`
        : `Use this one-time verification code to access your project workspace for <strong>${escapeHtml(projectTitle)}</strong> (<code>${escapeHtml(referenceCode)}</code>):`;
    const subjectLine = isRegister
        ? `${otp} is your R Tech Project Registration OTP`
        : `${otp} is your R Tech Student Portal Login OTP (${referenceCode})`;

    const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;background:#f8fafc;padding:24px;color:#0f172a;">
        <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
            <div style="background:#162467;color:#ffffff;padding:22px 24px;">
                <div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#a5f3fc;font-weight:700;">
                    ${headerTag}
                </div>
                <h2 style="margin:6px 0 0;font-size:20px;font-weight:800;">Verification OTP Code</h2>
            </div>
            <div style="padding:24px;">
                <p style="margin:0 0 12px;font-size:14px;color:#334155;">
                    Hi <strong>${escapeHtml(studentName || 'Student')}</strong>,
                </p>
                <p style="margin:0 0 16px;font-size:13px;color:#475569;line-height:1.6;">
                    ${leadCopy}
                </p>
                <div style="background:#f1f5f9;border:1px dashed #94a3b8;border-radius:12px;padding:18px;text-align:center;margin-bottom:16px;">
                    <span style="font-size:30px;font-weight:800;letter-spacing:8px;color:#162467;">${escapeHtml(otp)}</span>
                </div>
                <p style="margin:0;font-size:12px;color:#64748b;">
                    Valid for <strong>10 minutes</strong>. Never share this code with anyone outside your project group.
                </p>
            </div>
        </div>
    </div>`;

    const text = isRegister
        ? `R TECH SOLUTIONS — Project Registration Verification OTP\n\nHi ${studentName || 'Student'},\nYour OTP to verify email and register "${projectTitle}" is: ${otp}\nValid for 10 minutes.`
        : `R TECH SOLUTIONS — Student Portal Login OTP\n\nHi ${studentName || 'Student'},\nYour OTP for ${projectTitle} (${referenceCode}) is: ${otp}\nValid for 10 minutes.`;

    await dispatcher.send({
        to: [email],
        subject: subjectLine,
        html,
        text,
    });

    return { configured: true, sent: true };
};

const REQUEST_CATEGORY_LABELS = {
    instruction: 'Project Instruction',
    revision: 'Change / Revision Request',
    review_slot: 'Review / Viva Slot Request',
    payment_update: 'Installment Payment Proof',
};

exports.sendStudentInstructionEmail = async ({
    project,
    student,
    requestEntry,
    files = [],
    developerEmails = [],
}) => {
    const dispatcher = createMailDispatcher();
    if (!dispatcher.configured) {
        return { configured: false, sentTo: [] };
    }

    const recipientSet = new Set(
        [...getAdminNotifyEmails(), ...developerEmails]
            .map((e) => String(e || '').trim().toLowerCase())
            .filter(Boolean)
    );
    const recipients = [...recipientSet];
    if (recipients.length === 0) {
        return { configured: true, sentTo: [] };
    }

    const refCode = project.referenceCode || `PRJ-${String(project._id).slice(-6).toUpperCase()}`;
    const projectName = project.name || refCode;
    const categoryLabel = REQUEST_CATEGORY_LABELS[requestEntry.category] || 'Project Instruction';
    const projectLink = `${TASKMATRIX_APP_URL}/projects/${project._id}`;
    const attachmentNames = files.map((f) => f.originalname);
    const attachmentCountLabel =
        attachmentNames.length === 1
            ? '1 Attachment'
            : attachmentNames.length > 1
              ? `${attachmentNames.length} Attachments`
              : requestEntry.driveLink
                ? '1 External Link'
                : 'No Attachments';
    const sentAtLabel = new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
    });
    const viewFileHref = requestEntry.driveLink || projectLink;

    const attachmentCardHtml =
        attachmentNames.length > 0
            ? attachmentNames
                  .map(
                      (fileName) => `
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f6fb;border:1px solid #e4ebf5;border-radius:14px;margin-bottom:14px;">
                    <tr>
                        <td style="padding:14px 16px;vertical-align:middle;width:44px;">
                            <div style="width:36px;height:40px;border-radius:8px;background:#0a2e5c;color:#ffffff;font-size:18px;line-height:40px;text-align:center;">
                                &#128196;
                            </div>
                        </td>
                        <td style="padding:14px 8px;vertical-align:middle;">
                            <div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.3;">${escapeHtml(requestEntry.subject)}</div>
                            <div style="font-size:12px;color:#475569;margin-top:3px;">Attached File: ${escapeHtml(fileName)}</div>
                        </td>
                        <td style="padding:14px 16px;vertical-align:middle;text-align:right;white-space:nowrap;">
                            <a href="${escapeHtml(viewFileHref)}" style="display:inline-block;background:#dcebff;color:#0a3b7c;text-decoration:none;font-size:12px;font-weight:700;padding:8px 14px;border-radius:999px;">
                                View File &#8599;
                            </a>
                        </td>
                    </tr>
                </table>`
                  )
                  .join('')
            : requestEntry.driveLink
              ? `
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f3f6fb;border:1px solid #e4ebf5;border-radius:14px;margin-bottom:14px;">
                    <tr>
                        <td style="padding:14px 16px;vertical-align:middle;width:44px;">
                            <div style="width:36px;height:40px;border-radius:8px;background:#0a2e5c;color:#ffffff;font-size:16px;line-height:40px;text-align:center;">
                                &#128279;
                            </div>
                        </td>
                        <td style="padding:14px 8px;vertical-align:middle;">
                            <div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.3;">${escapeHtml(requestEntry.subject)}</div>
                            <div style="font-size:12px;color:#475569;margin-top:3px;word-break:break-all;">${escapeHtml(requestEntry.driveLink)}</div>
                        </td>
                        <td style="padding:14px 16px;vertical-align:middle;text-align:right;white-space:nowrap;">
                            <a href="${escapeHtml(requestEntry.driveLink)}" style="display:inline-block;background:#dcebff;color:#0a3b7c;text-decoration:none;font-size:12px;font-weight:700;padding:8px 14px;border-radius:999px;">
                                View Link &#8599;
                            </a>
                        </td>
                    </tr>
                </table>`
              : '';

    const extraMetaHtml = [
        requestEntry.preferredSlot
            ? `<div style="margin-top:8px;font-size:12.5px;color:#0f172a;"><strong>Preferred Demo / Review Slot:</strong> ${escapeHtml(requestEntry.preferredSlot)}</div>`
            : '',
        requestEntry.transactionRef || requestEntry.paidAmountClaimed
            ? `<div style="margin-top:8px;font-size:12.5px;color:#0f172a;"><strong>Payment Claim:</strong> ${requestEntry.paidAmountClaimed ? escapeHtml(formatINR(requestEntry.paidAmountClaimed)) : ''} ${requestEntry.transactionRef ? `(Ref: ${escapeHtml(requestEntry.transactionRef)})` : ''}</div>`
            : '',
    ]
        .filter(Boolean)
        .join('');

    const html = `
    <div style="font-family:'Segoe UI',Arial,Helvetica,sans-serif;background:#eef3f9;padding:24px 12px;color:#0f172a;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #dbe4f0;">
            <!-- Header Brand Bar -->
            <tr>
                <td style="padding:20px 26px 16px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                        <tr>
                            <td style="vertical-align:middle;">
                                <table role="presentation" cellpadding="0" cellspacing="0">
                                    <tr>
                                        <td style="vertical-align:middle;padding-right:12px;">
                                            <div style="width:42px;height:42px;border-radius:10px;background:#0a3b7c;background-image:linear-gradient(135deg,#082854 0%,#1d75e8 100%);color:#ffffff;font-size:24px;font-weight:900;line-height:42px;text-align:center;font-style:italic;">
                                                R
                                            </div>
                                        </td>
                                        <td style="vertical-align:middle;">
                                            <div style="font-size:17px;font-weight:800;letter-spacing:0.6px;color:#061e40;line-height:1.15;">R TECH SOLUTIONS</div>
                                            <div style="font-size:11.5px;color:#475569;margin-top:2px;">Innovate &bull; Build &bull; Grow</div>
                                        </td>
                                    </tr>
                                </table>
                            </td>
                            <td style="vertical-align:middle;text-align:right;font-size:12.5px;color:#334155;font-weight:500;">
                                Project Notification
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>

            <!-- Navy Hero Banner (Project Name Highlighted) -->
            <tr>
                <td style="padding:0 22px 18px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#041f4a;background-image:linear-gradient(125deg,#03193b 0%,#083b7a 60%,#1260b8 100%);border-radius:16px;">
                        <tr>
                            <td style="padding:24px 20px 24px 24px;width:72px;vertical-align:middle;border-right:1px solid rgba(255,255,255,0.22);text-align:center;">
                                <div style="display:inline-block;width:48px;height:52px;border-radius:10px;border:2px solid #ffffff;color:#60b0ff;font-size:24px;line-height:48px;font-weight:800;">
                                    &#8679;
                                </div>
                            </td>
                            <td style="padding:24px 24px 24px 20px;vertical-align:middle;">
                                <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#6db8ff;">
                                    ${escapeHtml(categoryLabel)}
                                </div>
                                <div style="font-size:26px;font-weight:800;color:#ffffff;line-height:1.15;margin-top:4px;">
                                    ${escapeHtml(projectName)}
                                </div>
                                <div style="font-size:13px;color:#cfe2fb;margin-top:4px;font-weight:500;letter-spacing:0.4px;">
                                    ${escapeHtml(refCode)}
                                </div>
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>

            <!-- Main Content Card -->
            <tr>
                <td style="padding:0 22px 22px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #e2e8f0;border-radius:16px;background:#ffffff;">
                        <tr>
                            <td style="padding:20px 22px;">
                                <!-- Sender Line -->
                                <div style="font-size:16px;color:#334155;line-height:1.4;">
                                    From <strong style="color:#0f172a;">${escapeHtml(student.name)}</strong>
                                    (<a href="mailto:${escapeHtml(student.email)}" style="color:#1e62b5;text-decoration:underline;">${escapeHtml(student.email)}</a>)
                                </div>
                                <div style="font-size:12.5px;color:#475569;margin-top:8px;padding-bottom:14px;border-bottom:1px solid #e8eef5;">
                                    &#128197; ${escapeHtml(sentAtLabel.toUpperCase())} &nbsp;|&nbsp; &#128206; ${escapeHtml(attachmentCountLabel)}${student.phone ? ` &nbsp;|&nbsp; &#128222; ${escapeHtml(student.phone)}` : ''}
                                </div>

                                <div style="height:14px;"></div>

                                <!-- Attachment Card(s) -->
                                ${attachmentCardHtml}

                                <!-- Instruction / Message Callout -->
                                <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#e8f3ff;border:1px solid #cfe4ff;border-radius:14px;margin-bottom:22px;">
                                    <tr>
                                        <td style="padding:18px 14px 18px 18px;width:40px;vertical-align:top;">
                                            <div style="width:28px;height:28px;border-radius:999px;background:#1d75e8;color:#ffffff;font-size:15px;font-weight:800;line-height:28px;text-align:center;">
                                                i
                                            </div>
                                        </td>
                                        <td style="padding:18px 18px 18px 14px;border-left:1px solid #b8d6fa;vertical-align:top;">
                                            <div style="font-size:16px;font-weight:800;color:#0f172a;line-height:1.3;margin-bottom:6px;">
                                                ${escapeHtml(requestEntry.subject)}
                                            </div>
                                            <div style="font-size:13.5px;color:#334155;line-height:1.6;">
                                                ${escapeHtml(requestEntry.message).replace(/\n/g, '<br/>')}
                                            </div>
                                            ${extraMetaHtml}
                                        </td>
                                    </tr>
                                </table>

                                <!-- CTA Pill Button -->
                                <div style="text-align:center;">
                                    <a href="${escapeHtml(projectLink)}" style="display:inline-block;background:#042454;background-image:linear-gradient(120deg,#031b40 0%,#0a3d82 100%);color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:13px 30px;border-radius:999px;">
                                        &#8599; Open Project in TaskMatrix
                                    </a>
                                </div>
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>

            <!-- Footer -->
            <tr>
                <td style="padding:4px 26px 20px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-top:1px solid #e2e8f0;padding-top:14px;">
                        <tr>
                            <td style="vertical-align:middle;padding-top:12px;">
                                <div style="font-size:14px;font-weight:800;color:#061e40;letter-spacing:0.4px;">R TECH SOLUTIONS</div>
                                <div style="font-size:11.5px;color:#475569;margin-top:2px;">Your Partner in Innovation</div>
                            </td>
                            <td style="vertical-align:middle;text-align:right;padding-top:12px;border-left:1px solid #e2e8f0;padding-left:16px;font-size:11.5px;color:#334155;line-height:1.6;">
                                <div>&#9993; tech@rtechsolutions.online</div>
                                <div>&#127760; www.rtechsolutions.online</div>
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>

            <!-- Bottom Accent Strip -->
            <tr>
                <td style="height:10px;background:#041f4a;background-image:linear-gradient(90deg,#041f4a 0%,#0d4ea3 65%,#1d75e8 100%);font-size:0;line-height:0;">&nbsp;</td>
            </tr>
        </table>
    </div>`;

    const text = [
        `[${projectName}] ${categoryLabel} (${refCode})`,
        `From: ${student.name} (${student.email} | ${student.phone})`,
        `Subject: ${requestEntry.subject}`,
        '',
        requestEntry.message,
        requestEntry.preferredSlot ? `Preferred Slot: ${requestEntry.preferredSlot}` : '',
        requestEntry.transactionRef ? `Transaction Ref: ${requestEntry.transactionRef}` : '',
        requestEntry.paidAmountClaimed ? `Claimed Paid Amount: ${formatINR(requestEntry.paidAmountClaimed)}` : '',
        requestEntry.driveLink ? `External Link: ${requestEntry.driveLink}` : '',
        attachmentNames.length > 0 ? `Attached Files: ${attachmentNames.join(', ')}` : '',
        `Open in TaskMatrix: ${projectLink}`,
    ]
        .filter(Boolean)
        .join('\n');

    const mailAttachments = files.map((f) => ({
        filename: f.originalname,
        content: f.buffer,
        contentType: f.mimetype,
    }));

    await dispatcher.send({
        to: recipients,
        subject: `[${projectName}] ${categoryLabel}: ${requestEntry.subject} — ${student.name}`,
        html,
        text,
        replyTo: student.email,
        attachments: mailAttachments,
    });

    return { configured: true, sentTo: recipients };
};

exports.sendStudentPortalUpdateEmail = async ({
    project,
    recipientEmails = [],
    heading,
    title,
    message,
    stageLabel = '',
}) => {
    const dispatcher = createMailDispatcher();
    const recipients = [...new Set(recipientEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))];
    if (!dispatcher.configured || recipients.length === 0) {
        return { configured: dispatcher.configured, sentTo: [] };
    }

    const refCode = project.referenceCode || `PRJ-${String(project._id).slice(-6).toUpperCase()}`;
    const projectName = project.name || refCode;
    const html = `
    <div style="font-family:'Segoe UI',Arial,sans-serif;background:#eef3f9;padding:24px 12px;color:#0f172a;">
        <div style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dbe4f0;">
            <div style="background:#041f4a;background-image:linear-gradient(125deg,#03193b 0%,#083b7a 60%,#1260b8 100%);color:#ffffff;padding:22px 26px;">
                <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#6db8ff;font-weight:700;">
                    ${escapeHtml(heading || 'Project Progress Update')}
                </div>
                <h2 style="margin:6px 0 2px;font-size:22px;font-weight:800;">${escapeHtml(projectName)}</h2>
                <div style="font-size:12px;color:#cfe2fb;">${escapeHtml(refCode)}</div>
            </div>
            <div style="padding:24px 26px;">
                ${stageLabel ? `<div style="display:inline-block;padding:4px 10px;border-radius:999px;background:#e8f3ff;color:#0a3b7c;font-size:11px;font-weight:700;margin-bottom:10px;">Stage: ${escapeHtml(stageLabel)}</div>` : ''}
                <h3 style="margin:0 0 8px;font-size:16px;color:#0f172a;">${escapeHtml(title)}</h3>
                <p style="margin:0 0 18px;font-size:13px;color:#334155;line-height:1.65;">
                    ${escapeHtml(message).replace(/\n/g, '<br/>')}
                </p>
                <a href="${escapeHtml(STUDENT_PORTAL_URL)}" style="display:inline-block;background:#042454;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:999px;font-size:12px;font-weight:700;">
                    Open R Tech Student Portal &rarr;
                </a>
            </div>
        </div>
    </div>`;

    const text = `${heading || 'Project Update'} — ${projectName} (${refCode})\n${stageLabel ? `Stage: ${stageLabel}\n` : ''}\n${title}\n${message}\n\nCheck live details at: ${STUDENT_PORTAL_URL}`;

    await dispatcher.send({
        to: recipients,
        subject: `[${projectName}] ${title} — R TECH SOLUTIONS`,
        html,
        text,
    });

    return { configured: true, sentTo: recipients };
};
