'use client';

import { useEffect, useState } from 'react';

interface BackgroundVideoProps {
    videoUrl?: string;
}

const DEFAULT_VIDEO = 'https://res.cloudinary.com/dmeviky6f/video/upload/v1769730001/skproduction/library/xekeqyyrwf7zlwvwgmtg.mp4';

const BackgroundVideo = ({ videoUrl }: BackgroundVideoProps) => {
    // Optional CDN media must not hold up the page's load event.
    const [ready, setReady] = useState(false);
    useEffect(() => {
        const showVideo = () => setReady(true);
        if (document.readyState === 'complete') showVideo();
        else window.addEventListener('load', showVideo, { once: true });
        return () => window.removeEventListener('load', showVideo);
    }, []);
    const source = videoUrl || DEFAULT_VIDEO;

    return (
        <div className="fixed inset-0 z-[-1] w-full h-full overflow-hidden">
            {ready && <video
                key={source}
                autoPlay
                loop
                muted
                playsInline
                crossOrigin="anonymous"
                className="absolute top-0 left-0 w-full h-full object-cover opacity-40 transition-opacity duration-1000"
            >
                <source src={source} type="video/mp4" />
            </video>}

            {/* Global Overlay */}
            <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" />
        </div>
    );
};

export default BackgroundVideo;
