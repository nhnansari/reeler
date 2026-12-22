import React from 'react';
import { Composition } from 'remotion';
import { CardEdit, CardEditProps } from './CardEdit.js';

const defaultProps: CardEditProps = {
  cards: [
    {
      badge: '01',
      title: 'Aesthetic Card Edits',
      subtitle: 'Smooth spring physics, 3D flips, and modern typography.',
      accentColor: '#6366f1',
      durationSeconds: 3,
    },
  ],
  backgroundColor: '#09090b',
  transition: 'slide',
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="CardEdit"
        component={CardEdit as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={90}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={defaultProps as unknown as Record<string, unknown>}
        calculateMetadata={({ props }: { props: Record<string, unknown> }) => {
          const typed = props as unknown as CardEditProps;
          const fps = typed.fps || 30;
          const totalSeconds = (typed.cards || []).reduce(
            (sum, c) => sum + Math.max(0.5, c.durationSeconds || 3),
            0,
          );
          return {
            fps,
            durationInFrames: Math.max(30, Math.round(totalSeconds * fps)),
          };
        }}
      />
    </>
  );
};
