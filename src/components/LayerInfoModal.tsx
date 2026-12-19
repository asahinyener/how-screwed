import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Info, X } from 'lucide-react';
import type { MapMode } from '../types';
import { LAYER_ICONS, LAYER_INFO } from '../lib/layers';

const ORDER: MapMode[] = ['land', 'heat', 'dry', 'wet', 'extreme', 'migration', 'inbound', 'symptoms'];

export function LayerInfoModal({ open, current, onSelect, onClose }: {
  open: boolean;
  current: MapMode;
  onSelect: (m: MapMode) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="modal-backdrop layer-info-backdrop" onMouseDown={onClose} role="presentation">
      <div className="modal layer-info-modal" role="dialog" aria-modal="true" aria-label="About map layers" onMouseDown={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close layer info">
          <X size={20} />
        </button>
        <div className="modal-body">
          <div className="eyebrow">MAP LAYERS &amp; DATA</div>
          <h2 className="modal-title layer-info-title">What the map shows<em>.</em></h2>
          <p className="modal-lede">
            Pick a layer to put it on the map. Click the active layer&apos;s icon again — or the <b>i</b> button in the dock — to return here for what it measures, its source and its limits.
          </p>
          <div className="layer-info-list">
            {ORDER.map((m) => {
              const Icon = LAYER_ICONS[m];
              const info = LAYER_INFO[m];
              const active = m === current;
              return (
                <button key={m} className={`layer-info-row ${active ? 'active' : ''}`} onClick={() => onSelect(m)}>
                  <span className="layer-info-icon"><Icon size={19} strokeWidth={2.1} /></span>
                  <span className="layer-info-text">
                    <b>{info.tab} <small>{info.title}</small></b>
                    <span>{info.what}</span>
                    <em>{info.source}</em>
                    {info.caveat && <i>{info.caveat}</i>}
                  </span>
                  <span className="layer-info-go">{active ? 'Active' : 'Show layer'} <ArrowRight size={13} /></span>
                </button>
              );
            })}
          </div>
          <div className="evidence-note">
            <Info size={13} />
            <span>Every map layer is a screening visualisation, not a local warning. The legend on the map repeats the scale and caveats; the dossier and receipts contain the full method and uncertainty.</span>
          </div>
        </div>
      </div>
    </div>
  , document.body);
}
