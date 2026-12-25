"use client";

import { useState } from "react";
import { formatTemplate, t } from "./home-i18n";
import type { PdpImage } from "./pdp-types";

function Placeholder({ alt }: { alt: string }) {
  return (
    <div className="pdp-gallery__placeholder" role="img" aria-label={alt}>
      <svg viewBox="0 0 80 100" fill="none" aria-hidden="true" focusable="false">
        <rect x="18" y="24" width="44" height="60" rx="6" stroke="currentColor" strokeWidth="2" />
        <path d="M30 24v-8h20v8" stroke="currentColor" strokeWidth="2" />
        <path d="M28 56h24" stroke="currentColor" strokeWidth="2" />
      </svg>
    </div>
  );
}

export function PdpGallery({ images, title }: { images: readonly PdpImage[]; title: string }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const selected = images[activeIndex] ?? images[0];
  const fallbackAlt = formatTemplate(t("pdp.gallery.placeholderAlt"), { title });
  const currentAlt = selected?.alt || fallbackAlt;
  const showThumbnails = images.length > 1;

  return (
    <div className="pdp-gallery">
      <div className="pdp-gallery__main">
        {selected?.url ? (
          <img src={selected.url} alt={currentAlt} decoding="async" />
        ) : (
          <Placeholder alt={currentAlt} />
        )}
      </div>
      {showThumbnails && (
        <div
          className="pdp-gallery__thumbs"
          role="group"
          aria-label={t("pdp.gallery.thumbnailsLabel")}
        >
          {images.map((image, index) => {
            const label = formatTemplate(t("pdp.gallery.thumbnail"), {
              index: index + 1,
              total: images.length
            });
            return (
              <button
                key={image.id}
                type="button"
                className="pdp-gallery__thumb"
                aria-label={label}
                aria-pressed={index === activeIndex}
                onClick={() => setActiveIndex(index)}
              >
                {image.url ? (
                  <img src={image.url} alt="" loading="lazy" decoding="async" />
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                    <rect
                      x="5"
                      y="6"
                      width="14"
                      height="14"
                      rx="2"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
