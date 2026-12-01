import * as RadixTooltip from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';

export function TooltipProvider({
  children,
  delayDuration = 350,
}: {
  children: ReactNode;
  delayDuration?: number;
}) {
  return (
    <RadixTooltip.Provider delayDuration={delayDuration} skipDelayDuration={120}>
      {children}
    </RadixTooltip.Provider>
  );
}

export function Tooltip({
  content,
  description,
  side = 'top',
  align = 'center',
  sideOffset = 8,
  disabled = false,
  children,
}: {
  content: ReactNode;
  description?: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  disabled?: boolean;
  children: ReactNode;
}) {
  if (disabled || !content) {
    return <>{children}</>;
  }

  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          align={align}
          sideOffset={sideOffset}
          className="ui-tooltip-content"
        >
          <div className="ui-tooltip-title">{content}</div>
          {description ? <div className="ui-tooltip-desc">{description}</div> : null}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
