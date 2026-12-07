import React from 'react';

interface BrandMarkProps {
  showTag?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ showTag = false }) => {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.62rem',
        fontFamily: 'var(--font-display)',
        fontWeight: 700,
        letterSpacing: '-0.025em',
        minWidth: 0,
      }}
    >
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: '8px',
          overflow: 'hidden',
          border: '1px solid rgba(214, 173, 98, 0.55)',
          background: '#050606',
          boxShadow: '0 2px 12px rgba(242, 201, 76, 0.16), inset 0 0 8px rgba(34, 197, 94, 0.14)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <img
          src="/logo.png"
          alt="ATHENA.IDE winged crest"
          width={34}
          height={34}
          loading="eager"
          decoding="sync"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      </span>

      <span style={{ fontSize: '1.08rem', color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
        ATHENA<span style={{ color: 'var(--athena-yellow)' }}>.IDE</span>
      </span>

      {showTag && (
        <span
          className="badge badge-success"
          style={{ fontSize: '0.62rem', padding: '0.12rem 0.45rem' }}
        >
          Offline-First
        </span>
      )}
    </span>
  );
};
