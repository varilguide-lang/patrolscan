import nodemailer from 'nodemailer'
import dotenv from 'dotenv'
dotenv.config()

// Build a transporter from env vars — called fresh on every send so it always
// picks up the current process.env values regardless of module load order.
function createTransporter() {
  const host = process.env.SMTP_HOST
  if (!host) {
    return null
  }

  return nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  })
}

// Uses EmailJS's HTTPS API when its keys are set (works where SMTP ports are
// blocked), then SMTP. Returns null when neither is configured.
// The EmailJS template must have To = {{to_email}}, Subject = {{subject}} and
// a body of {{{html}}}.
function createMailer() {
  const { EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY } = process.env
  if (!EMAILJS_SERVICE_ID) return createTransporter()

  return {
    async sendMail({ to, subject, html }) {
      const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          service_id: EMAILJS_SERVICE_ID,
          template_id: EMAILJS_TEMPLATE_ID,
          user_id: EMAILJS_PUBLIC_KEY,
          accessToken: EMAILJS_PRIVATE_KEY,
          template_params: { to_email: to, subject, html },
        }),
        signal: AbortSignal.timeout(10000),
      })
      if (!res.ok) throw new Error(`EmailJS rejected the email (${res.status}): ${await res.text()}`)
    },
  }
}

// Resolved inline so it is never computed before dotenv runs
function fromAddress() {
  return process.env.SMTP_FROM || 'PatrolScan <no-reply@patrolscan.app>'
}

/**
 * Send a password reset email to an admin.
 * @param {string} toEmail
 * @param {string} resetUrl  Full URL including the token, e.g. https://app.patrolscan.app/reset-password?token=xxx
 */
export async function sendAdminPasswordResetEmail(toEmail, resetUrl) {
  const transporter = createMailer()

  const html = `
    <div style="font-family:IBM Plex Sans,Arial,sans-serif;max-width:480px;margin:0 auto;background:#111111;color:#f5f5f5;border-radius:4px;overflow:hidden">
      <div style="background:#111111;padding:24px 28px 16px;border-bottom:2px solid #c1121f">
        <span style="font-size:16px;font-weight:700;color:#f5f5f5">Patrol</span><span style="font-size:16px;font-weight:700;color:#c1121f">Scan</span>
      </div>
      <div style="padding:28px">
        <p style="margin:0 0 8px;font-size:18px;font-weight:600">Reset your password</p>
        <p style="margin:0 0 24px;font-size:14px;color:#a3a3a3">
          We received a request to reset the password for your PatrolScan admin account.
          Click the button below to choose a new password. This link expires in <strong style="color:#f5f5f5">1 hour</strong>.
        </p>
        <a href="${resetUrl}"
           style="display:inline-block;background:#c1121f;color:#ffffff;text-decoration:none;padding:11px 24px;font-size:14px;font-weight:600;border-radius:4px">
          Reset password
        </a>
        <p style="margin:24px 0 0;font-size:12px;color:#a3a3a3">
          If you did not request this, ignore this email — your password will not change.<br>
          Link: <a href="${resetUrl}" style="color:#c1121f">${resetUrl}</a>
        </p>
      </div>
      <div style="padding:14px 28px;background:#0a0a0a;font-size:11px;color:#5c5c5c">
        PatrolScan &mdash; Security Operations &mdash; Authorized personnel only
      </div>
    </div>
  `

  if (!transporter) {
    // Dev fallback: print to console
    console.log('\n─── [PatrolScan] Admin password reset email ───')
    console.log(`To: ${toEmail}`)
    console.log(`Reset URL: ${resetUrl}`)
    console.log('───────────────────────────────────────────────\n')
    return
  }

  await transporter.sendMail({
    from: fromAddress(),
    to: toEmail,
    subject: 'PatrolScan — Reset your password',
    html,
  })
}

/**
 * Send a staff invitation email.
 * @param {string} toEmail      The invitee's email
 * @param {string} role         'admin' | 'supervisor'
 * @param {string} inviteUrl    Full URL with the invite token
 * @param {string} invitedBy    Email of the admin who sent the invite
 */
export async function sendStaffInviteEmail(toEmail, role, inviteUrl, invitedBy) {
  const transporter = createMailer()

  const roleLabel = role === 'supervisor' ? 'Supervisor' : 'Admin'

  const html = `
    <div style="font-family:IBM Plex Sans,Arial,sans-serif;max-width:480px;margin:0 auto;background:#111111;color:#f5f5f5;border-radius:4px;overflow:hidden">
      <div style="background:#111111;padding:24px 28px 16px;border-bottom:2px solid #c1121f">
        <span style="font-size:16px;font-weight:700;color:#f5f5f5">Patrol</span><span style="font-size:16px;font-weight:700;color:#c1121f">Scan</span>
      </div>
      <div style="padding:28px">
        <p style="margin:0 0 8px;font-size:18px;font-weight:600">You've been invited to PatrolScan</p>
        <p style="margin:0 0 6px;font-size:14px;color:#a3a3a3">
          <strong style="color:#f5f5f5">${invitedBy}</strong> has invited you to join as a
          <strong style="color:#f5f5f5">${roleLabel}</strong>.
        </p>
        <p style="margin:0 0 24px;font-size:14px;color:#a3a3a3">
          Click the button below to set your password and access the PatrolScan command center.
          This invite expires in <strong style="color:#f5f5f5">48 hours</strong>.
        </p>
        <a href="${inviteUrl}"
           style="display:inline-block;background:#c1121f;color:#ffffff;text-decoration:none;padding:11px 24px;font-size:14px;font-weight:600;border-radius:4px">
          Accept invite &amp; set password
        </a>
        <p style="margin:24px 0 0;font-size:12px;color:#a3a3a3">
          If you weren't expecting this, ignore this email.<br>
          Link: <a href="${inviteUrl}" style="color:#c1121f">${inviteUrl}</a>
        </p>
      </div>
      <div style="padding:14px 28px;background:#0a0a0a;font-size:11px;color:#5c5c5c">
        PatrolScan &mdash; Security Operations &mdash; Authorized personnel only
      </div>
    </div>
  `

  if (!transporter) {
    console.log('\n─── [PatrolScan] Staff invite email ───')
    console.log(`To: ${toEmail}`)
    console.log(`Role: ${roleLabel}`)
    console.log(`Invite URL: ${inviteUrl}`)
    console.log('───────────────────────────────────────\n')
    return
  }

  await transporter.sendMail({
    from: fromAddress(),
    to: toEmail,
    subject: `You've been invited to PatrolScan as ${roleLabel}`,
    html,
  })
}

/**
 * Send a PIN reset token to the admin who requested the guard PIN reset.
 * Guards have no email, so the token goes to the admin who requested the reset.
 * @param {string} adminEmail   Admin who triggered the reset
 * @param {string} guardName
 * @param {string} token        6-digit token the guard types on the reset screen
 */
export async function sendGuardPinResetEmail(adminEmail, guardName, token) {
  const transporter = createMailer()

  const html = `
    <div style="font-family:IBM Plex Sans,Arial,sans-serif;max-width:480px;margin:0 auto;background:#111111;color:#f5f5f5;border-radius:4px;overflow:hidden">
      <div style="background:#111111;padding:24px 28px 16px;border-bottom:2px solid #c1121f">
        <span style="font-size:16px;font-weight:700;color:#f5f5f5">Patrol</span><span style="font-size:16px;font-weight:700;color:#c1121f">Scan</span>
      </div>
      <div style="padding:28px">
        <p style="margin:0 0 8px;font-size:18px;font-weight:600">Guard PIN reset token</p>
        <p style="margin:0 0 20px;font-size:14px;color:#a3a3a3">
          A PIN reset was requested for guard <strong style="color:#f5f5f5">${guardName}</strong>.
          Share this one-time token with the guard. It expires in <strong style="color:#f5f5f5">30 minutes</strong>.
        </p>
        <div style="background:#1a1a1a;border:1px solid #2e2e2e;border-left:3px solid #c1121f;padding:16px 20px;font-size:28px;font-weight:700;letter-spacing:0.2em;color:#f5f5f5">
          ${token}
        </div>
        <p style="margin:20px 0 0;font-size:12px;color:#a3a3a3">
          The guard should enter this token on the PIN reset screen, then set a new 4-digit PIN.
        </p>
      </div>
      <div style="padding:14px 28px;background:#0a0a0a;font-size:11px;color:#5c5c5c">
        PatrolScan &mdash; Security Operations &mdash; Authorized personnel only
      </div>
    </div>
  `

  if (!transporter) {
    console.log('\n─── [PatrolScan] Guard PIN reset token ───')
    console.log(`To: ${adminEmail}`)
    console.log(`Guard: ${guardName}`)
    console.log(`Token: ${token}`)
    console.log('──────────────────────────────────────────\n')
    return
  }

  await transporter.sendMail({
    from: fromAddress(),
    to: adminEmail,
    subject: `PatrolScan — PIN reset token for ${guardName}`,
    html,
  })
}
