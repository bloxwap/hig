'use client';

import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {Example} from '../src/examples';

const LazyModalPreview = lazy(() => import('../src/modal-preview'));
function ModalPreview(props: React.ComponentProps<typeof LazyModalPreview>) {
  return <LazyModalPreview {...props}/>;
}
const FeedbackBlock = lazy(() => import('../src/feedback-block'));

const previewStates: Record<string, string> = {SwapBlock: 'swap', QRCode: 'dark-on-light', LiveActivityBlock: 'all-modes'};
const previewReveal = new WeakMap<Element, () => void>();
let sharedPreviewObserver: IntersectionObserver | null = null;
function observePreview(node: Element, onVisible: () => void) {
  if (!sharedPreviewObserver) {
    sharedPreviewObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const callback = previewReveal.get(entry.target);
        previewReveal.delete(entry.target);
        sharedPreviewObserver?.unobserve(entry.target);
        callback?.();
      }
    }, {rootMargin: '240px'});
  }
  previewReveal.set(node, onVisible);
  sharedPreviewObserver.observe(node);
  return () => {
    previewReveal.delete(node);
    sharedPreviewObserver?.unobserve(node);
  };
}

export function HomeBlockPreview({name, eager}: {name: string; eager: boolean}) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(eager);

  useEffect(() => {
    if (visible || !host.current) return;
    if (!window.IntersectionObserver) { setVisible(true); return; }
    return observePreview(host.current, () => setVisible(true));
  }, [visible]);

  const placeholder = <div className="home-preview-placeholder" aria-hidden="true"/>;
  return <div ref={host} className="home-preview">
    {visible ? <Suspense fallback={placeholder}>
      {name === 'FeedbackBlock' ? <FeedbackBlock/> :
        <Example name={name} state={previewStates[name]} previewDialog={name === 'ModalBlock' ? ModalPreview : undefined}/>}
    </Suspense> : placeholder}
  </div>;
}
