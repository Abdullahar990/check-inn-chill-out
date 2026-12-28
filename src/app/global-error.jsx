'use client';

// Replaces the whole page when even the layout failed, so it brings everything it needs.
export default function GlobalError({ error, reset }) {
    return (
        <html lang="en">
            <body style={{ font: '17px/1.5 system-ui, sans-serif', maxWidth: 520, margin: '15vh auto', padding: '0 20px', color: '#0d1317', background: '#f3f5f7' }}>
                <title>Something went wrong</title>
                <main>
                    <h1>Something went wrong</h1>
                    <p>This page could not be shown. Your bookings are safe.{error.digest && ` If it happens again, note this number: ${error.digest}.`}</p>
                    <p><button type="button" onClick={reset} style={{ font: 'inherit', minHeight: 44, padding: '0 20px' }}>Try again</button></p>
                    {/* A full page load on purpose: the app itself has failed. */}
                    {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                    <p><a href="/">Back to hotels</a></p>
                </main>
            </body>
        </html>
    );
}
