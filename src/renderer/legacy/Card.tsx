// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/components/Card.tsx
import React from 'react';
import { colors, borderRadius, spacing, display } from './styles';

interface CardProps {
  title?: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
}

export function Card({ title, children, style }: CardProps) {
  return (
    <div
      style={{
        backgroundColor: colors.surface,
        border: `1px solid ${colors.borderSoft}`,
        borderRadius: borderRadius.lg,
        padding: spacing.lg,
        ...style,
      }}
    >
      {title && (
        <h3 style={{
          ...display,
          fontSize: '18px',
          fontWeight: 600,
          color: colors.text,
          marginBottom: spacing.md,
        }}>
          {title}
        </h3>
      )}
      {children}
    </div>
  );
}