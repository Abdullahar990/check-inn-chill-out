'use client';
import { useEffect, useState } from 'react';

// Runs an async loader; the value is undefined while loading. Wrap `load` in useCallback.
export function useLoad(load) {
    const [state, setState] = useState({});
    const [version, setVersion] = useState(0);
    useEffect(() => {
        let live = true;
        load().then((value) => live && setState({ load, value }));
        return () => { live = false; };
    }, [load, version]);
    return [state.load === load ? state.value : undefined, () => setVersion((v) => v + 1)];
}
