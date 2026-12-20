import { useEffect, useRef, useState } from 'react';

/**
 * Multi-touch & mouse resilient hold control hook.
 * Avoids iframe pointer-capture drops and Android long-press pointercancel bugs
 * so holding GAS while pressing Wheelie or Steering with the other thumb never cuts out.
 */
export function useHoldButton(onStart: () => void, onEnd: () => void) {
  const [pressed, setPressed] = useState(false);
  const mouseDownRef = useRef(false);
  const activeTouchCountRef = useRef(0);
  const onStartRef = useRef(onStart);
  const onEndRef = useRef(onEnd);
  onStartRef.current = onStart;
  onEndRef.current = onEnd;

  useEffect(() => {
    const handleGlobalRelease = () => {
      if (mouseDownRef.current || activeTouchCountRef.current > 0) {
        mouseDownRef.current = false;
        activeTouchCountRef.current = 0;
        setPressed(false);
        onEndRef.current();
      }
    };
    window.addEventListener('mouseup', handleGlobalRelease);
    window.addEventListener('blur', handleGlobalRelease);
    return () => {
      window.removeEventListener('mouseup', handleGlobalRelease);
      window.removeEventListener('blur', handleGlobalRelease);
      if (mouseDownRef.current || activeTouchCountRef.current > 0) {
        onEndRef.current();
      }
    };
  }, []);

  return {
    pressed,
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        e.preventDefault();
        activeTouchCountRef.current = e.targetTouches.length;
        setPressed(true);
        onStartRef.current();
      },
      onTouchMove: (e: React.TouchEvent) => {
        e.preventDefault();
      },
      onTouchEnd: (e: React.TouchEvent) => {
        e.preventDefault();
        activeTouchCountRef.current = e.targetTouches.length;
        if (e.targetTouches.length === 0) {
          setPressed(false);
          onEndRef.current();
        }
      },
      onTouchCancel: (e: React.TouchEvent) => {
        e.preventDefault();
        activeTouchCountRef.current = 0;
        setPressed(false);
        onEndRef.current();
      },
      onMouseDown: (e: React.MouseEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        mouseDownRef.current = true;
        setPressed(true);
        onStartRef.current();
      },
      onMouseUp: () => {
        if (mouseDownRef.current) {
          mouseDownRef.current = false;
          setPressed(false);
          onEndRef.current();
        }
      },
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
      },
    },
  };
}
