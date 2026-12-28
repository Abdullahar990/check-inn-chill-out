'use client';
import Link from 'next/link';
import { ErrorNote } from './components/States';

// `digest` is the number under which the server logged the error.
export default function Failed({ error, reset }) {
    return (
        <main className="page wrap narrow">
            <h1>Something went wrong</h1>
            <ErrorNote>
                <p>This page could not be shown. Your bookings are safe.{error.digest && ` If it happens again, note this number: ${error.digest}.`}</p>
                <p className="links"><button type="button" className="btn btn-primary" onClick={reset}>Try again</button><Link className="btn btn-plain" href="/">Back to hotels</Link></p>
            </ErrorNote>
        </main>
    );
}
