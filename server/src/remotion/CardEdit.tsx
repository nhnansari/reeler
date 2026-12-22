import React from 'react';
import {
  AbsoluteFill,
  Img,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export type CardTransition = 'slide' | 'flip' | 'zoom' | 'fade';

export interface CardItem {
  title: string;
  subtitle?: string;
  badge?: string;
  imageUrl?: string;
  accentColor?: string;
  durationSeconds?: number;
}

export interface CardEditProps {
  cards: CardItem[];
  backgroundColor?: string;
  transition?: CardTransition;
  fps?: number;
}

const CardSlide: React.FC<{
  card: CardItem;
  transition: CardTransition;
  durationInFrames: number;
  backgroundColor: string;
}> = ({ card, transition, durationInFrames, backgroundColor }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 120, mass: 0.8 },
  });

  const exitStart = Math.max(0, durationInFrames - 12);
  const exitProgress = interpolate(frame, [exitStart, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const accent = card.accentColor || '#6366f1';

  let transform = '';
  let opacity = 1;

  if (transition === 'slide') {
    const xIn = interpolate(enter, [0, 1], [width * 0.35, 0]);
    const xOut = interpolate(exitProgress, [0, 1], [0, -width * 0.35]);
    const scale = interpolate(enter, [0, 1], [0.92, 1]);
    transform = `translateX(${xIn + xOut}px) scale(${scale})`;
    opacity = interpolate(enter, [0, 0.4], [0, 1], { extrapolateRight: 'clamp' }) * (1 - exitProgress);
  } else if (transition === 'flip') {
    const rotY = interpolate(enter, [0, 1], [75, 0]) + interpolate(exitProgress, [0, 1], [0, -75]);
    transform = `perspective(1200px) rotateY(${rotY}deg)`;
    opacity = interpolate(enter, [0, 0.3], [0, 1], { extrapolateRight: 'clamp' }) * (1 - exitProgress);
  } else if (transition === 'zoom') {
    const scale = interpolate(enter, [0, 1], [0.72, 1]) + interpolate(exitProgress, [0, 1], [0, 0.18]);
    transform = `scale(${scale})`;
    opacity = interpolate(enter, [0, 0.35], [0, 1], { extrapolateRight: 'clamp' }) * (1 - exitProgress);
  } else {
    opacity = interpolate(enter, [0, 0.6], [0, 1], { extrapolateRight: 'clamp' }) * (1 - exitProgress);
    const y = interpolate(enter, [0, 1], [24, 0]);
    transform = `translateY(${y}px)`;
  }

  const cardWidth = Math.round(width * 0.82);
  const cardHeight = Math.round(height * 0.66);

  return (
    <AbsoluteFill
      style={{
        backgroundColor,
        justifyContent: 'center',
        alignItems: 'center',
        overflow: 'hidden',
      }}
    >
      {/* Ambient glow */}
      <div
        style={{
          position: 'absolute',
          width: cardWidth * 1.1,
          height: cardWidth * 1.1,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${accent}44 0%, transparent 70%)`,
          filter: 'blur(60px)',
          transform: `scale(${interpolate(enter, [0, 1], [0.8, 1.05])})`,
        }}
      />

      {/* Main Card */}
      <div
        style={{
          width: cardWidth,
          height: cardHeight,
          borderRadius: 36,
          backgroundColor: 'rgba(24, 24, 27, 0.85)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          boxShadow: '0 32px 80px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255,255,255,0.06)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          transform,
          opacity,
        }}
      >
        {card.imageUrl ? (
          <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
            <Img
              src={card.imageUrl}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: `scale(${interpolate(frame, [0, durationInFrames], [1, 1.08])})`,
              }}
            />
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'linear-gradient(to top, rgba(24,24,27,0.95) 0%, transparent 55%)',
              }}
            />
          </div>
        ) : (
          <div
            style={{
              flex: 1,
              background: `linear-gradient(135deg, ${accent}33 0%, rgba(24,24,27,0.9) 100%)`,
            }}
          />
        )}

        <div
          style={{
            padding: '36px 40px 44px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {card.badge ? (
            <div
              style={{
                alignSelf: 'flex-start',
                padding: '8px 18px',
                borderRadius: 999,
                backgroundColor: `${accent}33`,
                border: `1px solid ${accent}88`,
                color: '#f8fafc',
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: 0.5,
                fontFamily: 'Inter, system-ui, sans-serif',
              }}
            >
              {card.badge}
            </div>
          ) : null}

          <div
            style={{
              color: '#ffffff',
              fontSize: 52,
              fontWeight: 800,
              lineHeight: 1.12,
              letterSpacing: -0.5,
              fontFamily: 'Inter, system-ui, sans-serif',
            }}
          >
            {card.title}
          </div>

          {card.subtitle ? (
            <div
              style={{
                color: '#cbd5e1',
                fontSize: 30,
                fontWeight: 400,
                lineHeight: 1.35,
                fontFamily: 'Inter, system-ui, sans-serif',
              }}
            >
              {card.subtitle}
            </div>
          ) : null}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const CardEdit: React.FC<CardEditProps> = ({
  cards,
  backgroundColor = '#09090b',
  transition = 'slide',
}) => {
  const { fps } = useVideoConfig();
  let currentFrame = 0;

  return (
    <AbsoluteFill style={{ backgroundColor }}>
      {cards.map((card, idx) => {
        const durFrames = Math.max(15, Math.round((card.durationSeconds || 3) * fps));
        const from = currentFrame;
        currentFrame += durFrames;
        return (
          <Sequence key={idx} from={from} durationInFrames={durFrames}>
            <CardSlide
              card={card}
              transition={transition}
              durationInFrames={durFrames}
              backgroundColor={backgroundColor}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
