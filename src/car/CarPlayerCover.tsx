import { Music2 } from 'lucide-react';

// Retain the home cover while the full-size image is loading or unavailable.
const showDecodedCover = (image: HTMLImageElement) => {
    const show = () => {
        if (image.isConnected) image.dataset.ready = '';
    };
    // onLoad already fired, so decode() is a best-effort smoothness hint: show on failure or timeout too.
    const timer = window.setTimeout(show, 600);
    const finish = () => {
        window.clearTimeout(timer);
        show();
    };
    if (typeof image.decode === 'function') void image.decode().then(finish, finish);
    else show();
};

export const CarPlayerCover = ({ preview, detail }: { preview: string | null; detail: string | null }) => {
    const base = preview || detail;
    return (
        <div className="car-theme-cover">
            <Music2 aria-hidden="true" />
            {base && (
                <img
                    key={base}
                    className="car-cover-base"
                    src={base}
                    decoding="async"
                    alt=""
                    onLoad={event => showDecodedCover(event.currentTarget)}
                />
            )}
            {preview && detail && detail !== preview && (
                <img
                    key={detail}
                    className="car-cover-detail"
                    src={detail}
                    decoding="async"
                    alt=""
                    onLoad={event => showDecodedCover(event.currentTarget)}
                />
            )}
        </div>
    );
};
