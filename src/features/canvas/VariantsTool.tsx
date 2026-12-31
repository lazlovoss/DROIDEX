// The frame toolbar's variant controls (spec §4). One click on Variants makes
// three variants and asks the chat's agent for them at once; the chevron beside
// it chooses what changes, how many, and a direction in the user's own words.
// While the chat has elements picked in the frame, the variants rework those
// elements, unless the options choose the whole frame.
// On a variant, Use this variant gives its design to the frame it was made from.
// Each holds, the busy one showing a spinner, while its source's set is busy.

import { translate, translateTemplate } from '../../i18n/language';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown } from '@droidex/icons';
import { Spinner } from '../../components/ui/Spinner';
import { Button } from '../../components/ui/Button';
import { Field, Input } from '../../components/ui/Field';
import { Popover } from '../../components/ui/Popover';
import { SegmentedControl, type Segment } from '../../components/ui/SegmentedControl';
import { Tooltip } from '../../components/ui/Tooltip';
import { elementLabel, elementName, type ElementPin } from './elementPins';
import { Labelled } from './ElementPanelRows';
import type { ToolButtonProps, ToolId } from './FrameToolbar';
import type { CanvasFrame } from '@droidex/protocol';
import {
  DEFAULT_VARIANT_CHOICE,
  type VariantChoice,
  type VariantCount,
  type VariantKind,
} from './variantRequests';
import type { VariantWork, VariantWorkView } from './variantSets';

const KINDS: Segment<VariantKind>[] = [
  { value: 'any', label: 'Any' },
  { value: 'layout', label: 'Layout' },
  { value: 'style', label: 'Style' },
  { value: 'colour', label: 'Colour' },
  { value: 'explore', label: 'Explore' },
];
const COUNTS: Segment<VariantCount>[] = [
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
];
const MAX_DIRECTION_LENGTH = 500;
const NO_PICKS: readonly ElementPin[] = [];
/** Wide enough for five kinds side by side, "Explore" untruncated. */
const OPTIONS_WIDTH_PX = 392;
/** Why a source's variant buttons hold while its set is busy. */
const BUSY_TIP: Record<VariantWork, string> = {
  making: 'Making variants…',
  using: 'Using a variant…',
};

export function VariantsTool({
  frame,
  picks,
  tool,
  work,
  onMake,
}: {
  frame: CanvasFrame;
  /** The elements the chat picked in the frame, which one click makes variants of. */
  picks: readonly ElementPin[];
  /** The bar's roving focus for each of the two buttons. */
  tool: (id: ToolId) => ToolButtonProps;
  work: VariantWorkView;
  onMake: (
    frame: CanvasFrame,
    choice: VariantChoice,
    picks: readonly ElementPin[],
  ) => Promise<void>;
}) {
  /** Whether the options are open, and whether they opened on the frame's picks. */
  const [open, setOpen] = useState<'closed' | 'frame' | 'picks'>('closed');
  const busy = useSyncExternalStore(work.subscribe, () => work.of(frame.designId));
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen('closed');
  }, []);
  // Work that starts on the set elsewhere, such as using one of its variants, closes the options.
  if (busy !== null && open !== 'closed') setOpen('closed');
  // Options opened on picks that have since gone would otherwise send the whole frame instead.
  if (open === 'picks' && picks.length === 0) setOpen('closed');

  const make = (choice: VariantChoice, of: readonly ElementPin[]) => {
    setOpen('closed');
    void onMake(frame, choice, of);
  };
  const toggleOptions = () => {
    if (open !== 'closed') setOpen('closed');
    else setOpen(picks.length > 0 ? 'picks' : 'frame');
  };

  const ask = translateTemplate('Make {0} variants', [String(DEFAULT_VARIANT_CHOICE.count)]);
  const askOfPicks =
    picks.length > 0
      ? translateTemplate('Make {0} variants of {1}', [
          String(DEFAULT_VARIANT_CHOICE.count),
          picksName(picks),
        ])
      : null;
  return (
    <>
      <Tooltip label={busy ? translate(BUSY_TIP[busy]) : (askOfPicks ?? ask)}>
        <button
          type="button"
          {...tool('variants')}
          className="canvas-tool canvas-tool-text relative"
          aria-label={
            askOfPicks ??
            translateTemplate('Make {0} variants of {1}', [
              String(DEFAULT_VARIANT_CHOICE.count),
              frame.name,
            ])
          }
          aria-disabled={busy !== null || undefined}
          aria-busy={busy === 'making' || undefined}
          onClick={() => {
            if (!busy) make(DEFAULT_VARIANT_CHOICE, picks);
          }}
        >
          <BusyLabel busy={busy === 'making'}>Variants</BusyLabel>
        </button>
      </Tooltip>
      <Tooltip label={busy ? translate(BUSY_TIP[busy]) : translate('Variant options')}>
        <button
          ref={anchor}
          type="button"
          {...tool('variant-options')}
          className="canvas-tool canvas-tool-chevron"
          aria-haspopup="dialog"
          aria-expanded={open !== 'closed'}
          aria-label={translateTemplate('Variant options for {0}', [frame.name])}
          aria-disabled={busy !== null || undefined}
          onClick={() => {
            if (!busy) toggleOptions();
          }}
        >
          <ChevronDown className="size-icon-sm" aria-hidden />
        </button>
      </Tooltip>
      <Popover
        open={open !== 'closed'}
        onClose={close}
        anchorRef={anchor}
        placement="bottom-start"
        width={OPTIONS_WIDTH_PX}
        label={translateTemplate('Variants of {0}', [frame.name])}
      >
        <VariantOptions frameName={frame.name} picks={picks} onMake={make} />
      </Popover>
    </>
  );
}

export function UseVariantTool({
  variant,
  source,
  tool,
  work,
  onUse,
}: {
  variant: CanvasFrame;
  /** The frame the variant was made from, which takes its design. */
  source: CanvasFrame;
  tool: (id: ToolId) => ToolButtonProps;
  work: VariantWorkView;
  onUse: (variant: CanvasFrame, source: CanvasFrame) => Promise<boolean>;
}) {
  const busy = useSyncExternalStore(work.subscribe, () => work.of(source.designId));
  return (
    <Tooltip
      label={
        busy
          ? translate(BUSY_TIP[busy])
          : translateTemplate('Replace {0} with this design', [source.name])
      }
    >
      <button
        type="button"
        {...tool('use-variant')}
        className="canvas-tool canvas-tool-text relative"
        aria-label={translateTemplate('Use this variant for {0}', [source.name])}
        aria-disabled={busy !== null || undefined}
        aria-busy={busy === 'using' || undefined}
        onClick={() => {
          if (!busy) void onUse(variant, source);
        }}
      >
        <BusyLabel busy={busy === 'using'}>Use this variant</BusyLabel>
      </button>
    </Tooltip>
  );
}

/** A tool's label, or a spinner in its place that keeps the tool's width. */
function BusyLabel({ busy, children }: { busy: boolean; children: string }) {
  if (!busy) return children;
  return (
    <>
      <span className="invisible">{children}</span>
      <span className="absolute inset-0 grid place-items-center">
        <Spinner className="size-icon-sm animate-spin" aria-hidden />
      </span>
    </>
  );
}

/** What a request names its picks by: the one pick's chip label, else how many. */
function picksName(picks: readonly ElementPin[]): string {
  return picks.length === 1
    ? elementLabel(picks[0])
    : translateTemplate('{0} picked elements', [String(picks.length)]);
}

function VariantOptions({
  frameName,
  picks,
  onMake,
}: {
  frameName: string;
  picks: readonly ElementPin[];
  onMake: (choice: VariantChoice, of: readonly ElementPin[]) => void;
}) {
  const [of, setOf] = useState<'frame' | 'picked'>('picked');
  const [kind, setKind] = useState(DEFAULT_VARIANT_CHOICE.kind);
  const [count, setCount] = useState(DEFAULT_VARIANT_CHOICE.count);
  const [direction, setDirection] = useState('');
  return (
    <form
      className="flex flex-col gap-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onMake({ kind, count, direction }, of === 'picked' ? picks : NO_PICKS);
      }}
    >
      {picks.length > 0 && (
        <Labelled label="Of">
          <SegmentedControl
            fill
            label="Of"
            options={[
              {
                value: 'frame',
                label: translateTemplate('Whole frame: {0}', [frameName]),
                text: translate('Whole frame'),
              },
              {
                value: 'picked',
                label: picksName(picks),
                numeric: picks.length > 1,
                text:
                  picks.length === 1
                    ? elementName(picks[0].element)
                    : translateTemplate('{0} elements', [String(picks.length)]),
              },
            ]}
            value={of}
            onChange={setOf}
          />
        </Labelled>
      )}
      <Labelled label="Change">
        <SegmentedControl
          fill
          label="Change"
          options={KINDS.map((option) => ({ ...option, label: translate(option.label) }))}
          value={kind}
          onChange={setKind}
        />
      </Labelled>
      <Labelled label="How many">
        <SegmentedControl
          fill
          label="How many"
          options={COUNTS}
          value={count}
          onChange={setCount}
        />
      </Labelled>
      <Field label="Direction (optional)">
        <Input
          variant="compact"
          value={direction}
          maxLength={MAX_DIRECTION_LENGTH}
          placeholder="More whitespace, a bolder headline…"
          onChange={(event) => {
            setDirection(event.target.value);
          }}
        />
      </Field>
      <Button type="submit" variant="primary" size="sm" className="self-end tabular-nums">
        {translateTemplate('Make {0} variants', [String(count)])}
      </Button>
    </form>
  );
}
