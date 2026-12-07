import React from 'react';
import type { LandingBackdropConfig } from './effects/types.js';
import { CustomBackdropCanvas } from './effects/CustomBackdropCanvas.js';
import { HoverRevealBackdrop } from './presets/HoverRevealBackdrop.js';
import { AsciiMagicBackdrop, AsciiRestBackdrop } from './presets/PremadePieceBackdrop.js';
import { AthenaEyes } from './presets/AthenaEyes.js';
import knightMaidenVideo from './knight-maiden-ascii/knight_maiden_landscape.mp4';
import knightMaidenPoster from './knight-maiden-ascii/preview_clean.png';

interface AddonBackdropStageProps {
  backdrop: LandingBackdropConfig;
  stageFit?: 'contain' | 'cover';
}

export const AddonBackdropStage: React.FC<AddonBackdropStageProps> = ({ backdrop, stageFit }) => {
  if (backdrop.kind === 'custom') {
    return (
      <CustomBackdropCanvas
        imageDataUrl={backdrop.imageDataUrl}
        options={stageFit ? { ...backdrop.options, fitMode: stageFit } : backdrop.options}
        maxSampleWidth={640}
      />
    );
  }
  if (backdrop.kind === 'knight-maiden') {
    return (
      <video
        src={knightMaidenVideo}
        poster={knightMaidenPoster}
        autoPlay
        loop
        muted
        playsInline
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: stageFit ?? 'contain',
          pointerEvents: 'none',
        }}
      />
    );
  }
  if (backdrop.kind === 'hover-reveal') {
    return <HoverRevealBackdrop options={backdrop.options} />;
  }
  if (backdrop.kind === 'wallpaper') {
    return (
      <img
        src={backdrop.imageDataUrl}
        alt={backdrop.imageName || 'Custom Background'}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: stageFit ?? backdrop.fitMode ?? 'contain',
          transform: backdrop.rotation ? `rotate(${backdrop.rotation}deg)` : undefined,
          pointerEvents: 'none',
        }}
      />
    );
  }
  if (backdrop.kind === 'ascii-rest') {
    return <AsciiRestBackdrop pieceId={backdrop.pieceId} stageFit={stageFit} />;
  }
  if (backdrop.kind === 'ascii-magic') {
    return <AsciiMagicBackdrop slug={backdrop.slug} stageFit={stageFit} />;
  }
  if (backdrop.kind === 'eyes') {
    return <AthenaEyes verticalRatio={0.28} />;
  }
  return null;
};

