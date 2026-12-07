/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file emailHtmlEscaping.test.js
 * @description Text a stranger typed must reach an email as text, not as HTML.
 *              The marketing site's contact form is public and its fields were
 *              pasted into the HTML body of an email sent from Pawse's own
 *              verified sender address, so anyone could put a styled "sign in
 *              here" link into Pawse's inbox. Portal feedback and the
 *              email-change notice (whose first name an admin or an SIS sync
 *              sets) did the same.
 */

const sentCommands = [];

jest.mock('@aws-sdk/client-ses', () => ({
    SESClient: jest.fn().mockImplementation(() => ({
        send: jest.fn(async (command) => {
            sentCommands.push(command.input);
            return { MessageId: 'test-message' };
        })
    })),
    SendEmailCommand: jest.fn().mockImplementation((input) => ({ input }))
}));

// setup.js replaces the email service with stubs; this suite needs the real one.
const emailService = jest.requireActual('../../services/emailService');

const LINK = '<a href="https://evil.example/login">Sign in to Pawse</a>';
const IMAGE = '<img src="https://evil.example/pixel.png">';
const QUOTE_BREAKOUT = 'x@example.com"><a href="https://evil.example">';

/** HTML body of the most recently sent email. */
function lastHtml() {
    return sentCommands[sentCommands.length - 1].Message.Body.Html.Data;
}

describe('Emails carry user-typed text as text', () => {
    beforeEach(() => {
        sentCommands.length = 0;
        process.env.SENDER_EMAIL_ADDRESS = 'noreply@example.com';
    });

    it('the public contact form cannot inject a link or an image', async () => {
        await emailService.sendContactFormEmail({
            schoolName: LINK,
            name: IMAGE,
            email: 'visitor@example.com',
            role: LINK,
            message: `${LINK}\n${IMAGE}`
        });

        const html = lastHtml();
        expect(html).not.toContain('<a href="https://evil.example');
        expect(html).not.toContain('<img');
        expect(html).toContain('&lt;a href=&quot;https://evil.example/login&quot;&gt;Sign in to Pawse&lt;/a&gt;');
    });

    it('a contact email address cannot break out of its mailto link', async () => {
        await emailService.sendContactFormEmail({
            schoolName: 'Lincoln High',
            name: 'Visitor',
            email: QUOTE_BREAKOUT,
            role: 'teacher'
        });

        expect(lastHtml()).not.toContain('<a href="https://evil.example');
    });

    it('portal feedback cannot inject markup through any field', async () => {
        await emailService.sendFeedbackEmail({
            type: 'bug',
            message: LINK,
            userEmail: QUOTE_BREAKOUT,
            userName: IMAGE,
            userRole: LINK,
            schoolName: LINK,
            currentPage: LINK,
            browserInfo: IMAGE
        });

        const html = lastHtml();
        expect(html).not.toContain('<a href="https://evil.example');
        expect(html).not.toContain('<img');
    });

    it('the email-change notice cannot carry markup in the name', async () => {
        await emailService.sendEmailChangeNotification('old@example.com', 'new@example.com', LINK);

        const html = lastHtml();
        expect(html).not.toContain('<a href="https://evil.example');
        expect(html).toContain('Hi &lt;a href=');
    });

    it('ordinary text still reads normally', async () => {
        await emailService.sendContactFormEmail({
            schoolName: 'St. Mary\'s & Lincoln',
            name: 'Ana López',
            email: 'ana@example.com',
            role: 'it_director',
            message: 'Line one\nLine two'
        });

        const html = lastHtml();
        expect(html).toContain('St. Mary&#39;s &amp; Lincoln');
        expect(html).toContain('Ana López');
        expect(html).toContain('IT Director');
        expect(html).toContain('<a href="mailto:ana@example.com">ana@example.com</a>');
    });
});
