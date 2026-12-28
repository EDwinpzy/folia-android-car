// Draw the short car player reveal on one viewport-sized canvas.

const TAU = Math.PI * 2;
const OUTLINE_STEPS = 120;
const WAVE_BANDS = [
    { trail: 0, color: '#d8c5ff', glow: '#9369f5', width: 2.6 },
    { trail: 23, color: '#87deff', glow: '#5961f9', width: 1.8 },
    { trail: 49, color: '#b48bfa', glow: '#734dd1', width: 1.3 },
];

const smooth = (x: number) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
};

const waveRadius = (radius: number, angle: number, time: number) =>
    radius + Math.min(radius * 0.35, 34) * (
        0.7 * Math.sin(5 * angle - 6.8 * time)
        + 0.3 * Math.sin(9 * angle + 5.2 * time)
    );

export const createCarPlayerWaterlight = (width: number, height: number, x: number, y: number) => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return undefined;

    const scale = Math.min(1, 1280 / width, 720 / height);
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    canvas.className = 'car-player-ripple';
    canvas.setAttribute('aria-hidden', 'true');
    context.scale(scale, scale);
    context.lineCap = 'round';

    const distance = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    const rays = Array.from({ length: OUTLINE_STEPS }, (_, index) => {
        const angle = TAU * index / OUTLINE_STEPS;
        return { angle, x: Math.cos(angle), y: Math.sin(angle) };
    });
    const sparks = Array.from({ length: width > 900 ? 42 : 28 }, (_, index) => ({
        angle: index * 2.39996,
        delay: 0.05 + 0.013 * (index % 15),
        speed: 0.27 + (index % 9) * 0.053,
        size: 0.8 + (index % 5) * 0.34,
        drift: ((index % 7) - 3) * 0.20,
    }));

    const draw = (time: number) => {
        context.clearRect(0, 0, width + 1, height + 1);
        const travel = 1 - (1 - time) ** 1.32;
        const front = 11 + travel * (distance + 65);
        const strength = smooth(time / 0.12) * (1 - smooth((time - 0.63) / 0.37));

        for (const band of WAVE_BANDS) {
            const radius = Math.max(0, front - band.trail);
            if (radius < 8) continue;
            context.beginPath();
            rays.forEach((ray, index) => {
                const drift = waveRadius(radius, ray.angle, time + band.trail / 100);
                const px = x + drift * ray.x;
                const py = y + drift * ray.y;
                if (index === 0) context.moveTo(px, py);
                else context.lineTo(px, py);
            });
            context.closePath();
            context.strokeStyle = band.glow;
            context.globalAlpha = strength * 0.15;
            context.lineWidth = 15;
            context.stroke();
            context.globalAlpha = strength * 0.24;
            context.lineWidth = 7;
            context.stroke();
            context.strokeStyle = band.color;
            context.globalAlpha = strength * 0.78;
            context.lineWidth = band.width;
            context.stroke();
        }

        // Bright trails slide along the curled wave front and dissolve at the edges.
        for (let index = 0; index < 8; index += 1) {
            const angle = index * TAU / 8 + 1.6 * time;
            const lead = waveRadius(front, angle, time);
            const tailAngle = angle - 0.12;
            const tail = waveRadius(front, tailAngle, time);
            const px = x + lead * Math.cos(angle);
            const py = y + lead * Math.sin(angle);
            const tx = x + tail * Math.cos(tailAngle);
            const ty = y + tail * Math.sin(tailAngle);
            const trail = context.createLinearGradient(tx, ty, px, py);
            trail.addColorStop(0, '#b39cff00');
            trail.addColorStop(1, '#eef7ff');
            context.globalAlpha = strength * 0.9;
            context.strokeStyle = trail;
            context.lineWidth = 2.8;
            context.beginPath();
            context.moveTo(tx, ty);
            context.quadraticCurveTo(
                x + (lead + tail) * 0.51 * Math.cos(angle - 0.055),
                y + (lead + tail) * 0.51 * Math.sin(angle - 0.055),
                px, py,
            );
            context.stroke();
            context.fillStyle = '#f2eaff';
            context.beginPath();
            context.arc(px, py, 2.5, 0, TAU);
            context.fill();
        }

        for (const spark of sparks) {
            const age = time - spark.delay;
            if (age <= 0) continue;
            const drift = distance * spark.speed * (1 - (1 - age) ** 1.6);
            const angle = spark.angle + spark.drift * age;
            const px = x + (24 + drift) * Math.cos(angle);
            const py = y + (24 + drift) * Math.sin(angle);
            const alpha = smooth(age / 0.09) * (1 - smooth((age - 0.18) / 0.54));
            context.fillStyle = '#b591ff';
            context.globalAlpha = alpha * 0.18;
            context.beginPath();
            context.arc(px, py, spark.size * 2.6, 0, TAU);
            context.fill();
            context.fillStyle = '#e7d6ff';
            context.globalAlpha = alpha * 0.83;
            context.beginPath();
            context.arc(px, py, spark.size, 0, TAU);
            context.fill();
        }
        context.globalAlpha = 1;
    };

    return { canvas, draw };
};
