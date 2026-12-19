import { useEffect, useRef, useState } from "react";
import type { ComponentProps, PointerEvent as ReactPointerEvent } from "react";

export function SchedulerFrame(props: ComponentProps<"div">) {
  const [displayed, setDisplayed] = useState(props);
  const [held, setHeld] = useState(false);
  const pointers = useRef(new Set<number>());

  // The Lite React wrapper redraws on a prop update. Keep its element and the
  // matching Now marker in place while DayPilot owns the pointer gesture.
  if (!held && displayed !== props) setDisplayed(props);

  useEffect(() => {
    const active = pointers.current;
    let resumeFrame: number | null = null;

    function resume() {
      if (resumeFrame !== null) return;
      // DayPilot handles the mouseup or touchend that follows pointerup.
      resumeFrame = requestAnimationFrame(() => {
        resumeFrame = null;
        if (!active.size) setHeld(false);
      });
    }

    function release(event: PointerEvent) {
      if (active.delete(event.pointerId) && !active.size) resume();
    }

    function blur() {
      if (!active.size) return;
      active.clear();
      resume();
    }

    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("blur", blur);
      if (resumeFrame !== null) cancelAnimationFrame(resumeFrame);
    };
  }, []);

  function hold(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    pointers.current.add(event.pointerId);
    setHeld(true);
  }

  return <div {...displayed} onPointerDownCapture={hold} />;
}
