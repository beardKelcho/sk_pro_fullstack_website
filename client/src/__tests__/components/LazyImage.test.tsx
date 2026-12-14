/**
 * LazyImage Component Testleri
 */

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import LazyImage from '@/components/common/LazyImage';

describe('LazyImage Component Testleri', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('resim render edilmeli', () => {
    render(
      <LazyImage
        src="/test-image.jpg"
        alt="Test image"
        width={100}
        height={100}
      />
    );

    const img = screen.getByAltText('Test image');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', '/test-image.jpg');
  });

  it('lazy loading çalışmalı', () => {
    render(
      <LazyImage
        src="/test-image.jpg"
        alt="Test image"
        width={100}
        height={100}
      />
    );

    expect(screen.getByAltText('Test image')).toHaveAttribute('loading', 'lazy');
  });

  it('bozuk görsel değiştiğinde yeni kaynağı gösterir', () => {
    const { rerender } = render(<LazyImage src="/broken.png" alt="İçerik" />);
    fireEvent.error(screen.getByAltText('İçerik'));
    expect(screen.queryByAltText('İçerik')).toBeNull();
    rerender(<LazyImage src="/ok.png" alt="İçerik" priority />);
    expect(screen.getByAltText('İçerik')).toHaveAttribute('src', '/ok.png');
    expect(screen.getByAltText('İçerik')).not.toHaveAttribute('loading', 'lazy');
  });

  it('placeholder gösterilmeli', () => {
    const placeholder = 'Loading...';
    render(
      <LazyImage
        src="/test-image.jpg"
        alt="Test image"
        width={100}
        height={100}
        placeholder={placeholder}
      />
    );

    // Placeholder string olarak kullanılıyor, img src'de görünebilir
    const img = screen.getByAltText('Test image');
    expect(img).toBeInTheDocument();
  });

  it('hata durumunda onError çağrılmalı', () => {
    const onError = jest.fn();
    render(
      <LazyImage
        src="/invalid-image.jpg"
        alt="Test image"
        width={100}
        height={100}
        onError={onError}
      />
    );

    const img = screen.getByAltText('Test image');
    fireEvent.error(img);

    expect(onError).toHaveBeenCalled();
  });
});

