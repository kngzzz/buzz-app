// A plain-ACP harness's New agent choices, agent settings and setup dialog.
// Its models and thinking levels are the harness's own, listed from it; its
// providers and keys are set up with its own command, never here.
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { sessionScope } from "../../features/agent-harness/session-scope";
import { AgentInstructions } from "../../features/agents/AgentInstructions";
import { AgentSaveButton } from "../../features/agents/AgentSaveButton";
import { ModelDiscoveryRecovery } from "../../features/agents/ModelDiscoveryRecovery";
import { ModelPicker } from "../../features/agents/ModelPicker";
import { ProviderDialogActions } from "../../features/agents/ProviderDialogActions";
import type {
  AgentCreateProps,
  AgentViewProps,
} from "../../features/agents/service";
import { Button } from "../../shared/design-system/ui/Button";
import { Field } from "../../shared/design-system/ui/Field";
import { Input } from "../../shared/design-system/ui/Input";
import { Select } from "../../shared/design-system/ui/Select";
import { SettingsGroup } from "../../shared/design-system/ui/SettingsGroup";
import { validWorkspace } from "../codex/config";
import {
  type Config,
  DEFAULT_CONFIG,
  config as readConfig,
} from "../goose/runtime";
import type { PlainSpec } from "./harness";
import type { PlainSetup, Tested } from "./setup";

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const named = (level: string) => level.charAt(0).toUpperCase() + level.slice(1);

/** A compact choice with its error and Try again, as one block. */
const RECOVERY =
  "flex max-w-full flex-wrap items-center justify-end gap-2 text-right text-body-sm";

const SCOPES = [
  {
    label: "",
    options: [
      { value: "thread", label: "One session per thread" },
      { value: "channel", label: "One session per channel" },
      { value: "community", label: "One session per community" },
    ],
  },
];

type Read<T> =
  | { status: "loading"; value?: T }
  | { status: "ready"; value: T }
  | { status: "error"; error: string; value?: T };

/** `read()` as it settles, read again when `key` changes or on `retry`. A
 * value already shown stays while it is read again. */
function useRead<T>(read: () => Promise<T>, key: string) {
  const [state, setState] = useState<Read<T>>({ status: "loading" });
  const [round, setRound] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `read` follows `key`.
  useEffect(() => {
    let current = true;
    setState((prior) => ({
      status: "loading",
      ...(prior.value === undefined ? {} : { value: prior.value }),
    }));
    read().then(
      (value) => current && setState({ status: "ready", value }),
      (error: unknown) =>
        current &&
        setState((prior) => ({
          status: "error",
          error: message(error),
          ...(prior.value === undefined ? {} : { value: prior.value }),
        })),
    );
    return () => {
      current = false;
    };
  }, [key, round]);
  return [state, () => setRound((value) => value + 1)] as const;
}

export function createTabs({
  spec,
  setup,
}: Readonly<{ spec: PlainSpec; setup: PlainSetup }>) {
  const { title, command } = spec;

  /** Counts the setup checks that have settled: each clears what was read. */
  function useChecks() {
    const checking =
      useSyncExternalStore(setup.subscribe, setup.snapshot).readiness ===
      "checking";
    const wasChecking = useRef(checking);
    const [checks, setChecks] = useState(0);
    useEffect(() => {
      if (wasChecking.current && !checking) setChecks((count) => count + 1);
      wasChecking.current = checking;
    }, [checking]);
    return checks;
  }

  /** Asks the model for one short reply. */
  function TestConnection({ model }: Readonly<{ model: string }>) {
    // A result belongs to the model it tested.
    const [result, setResult] = useState<{
      model: string;
      tested: Tested | "testing";
    }>();
    const tested = result?.model === model ? result.tested : undefined;
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={tested === "testing"}
          loading={tested === "testing"}
          onClick={async () => {
            setResult({ model, tested: "testing" });
            setResult({ model, tested: await setup.test(model) });
          }}
        >
          Test connection
        </Button>
        {tested && tested !== "testing" && (
          <p
            role={tested.ok ? "status" : "alert"}
            className={tested.ok ? "m-0 text-body-sm" : "buzz-field-error m-0"}
          >
            {tested.message}
          </p>
        )}
      </div>
    );
  }

  /** What the harness runs on, where it is set up, and a test that it
   * answers. Its settings stay its own: this only reads them. */
  function ProviderDialogBody({ onClose }: { onClose(): void }) {
    const state = useSyncExternalStore(setup.subscribe, setup.snapshot);
    const checking = state.readiness === "checking";
    return (
      <div className="grid gap-4">
        {state.readiness === "ready" ? (
          <p role="status" className="m-0">
            {title} {state.account}.
          </p>
        ) : checking ? (
          <p role="status" className="m-0">
            Reading {title}'s settings…
          </p>
        ) : (
          <p role="alert" className="m-0">
            {state.attentionDescription ?? `${title} is not set up.`}
          </p>
        )}
        <p className="m-0 text-body-sm">
          {title}'s providers, keys and sign-ins are its own. Set them up with
          the <code>{command}</code> command in a terminal, then choose Refresh.
        </p>
        {state.readiness === "ready" && <TestConnection model="" />}
        <ProviderDialogActions>
          <Button onClick={onClose}>Close</Button>
          <Button
            variant="primary"
            disabled={checking}
            loading={checking}
            onClick={() => void setup.check()}
          >
            Refresh
          </Button>
        </ProviderDialogActions>
      </div>
    );
  }

  /** The instructions a new agent starts with. */
  function Create({ config, onChange, disabled }: AgentCreateProps<Config>) {
    const current = readConfig(config);
    return (
      <AgentInstructions
        creation
        value={current.instructions}
        disabled={disabled}
        onChange={(instructions) => onChange({ ...current, instructions })}
      />
    );
  }

  /** The model field: the harness's own models, and its settings' pick as
   * the default. */
  function ModelField({
    value,
    compact = false,
    appearance,
    disabled = false,
    onChange,
    onReadyChange,
  }: Readonly<{
    value: string;
    compact?: boolean;
    appearance?: AgentCreateProps<Config>["modelAppearance"];
    disabled?: boolean;
    onChange(model: string): void;
    onReadyChange?: ((ready: boolean) => void) | undefined;
  }>) {
    const checks = useChecks();
    const [catalog, reload] = useRead(() => setup.catalog(), `${checks}`);
    const fallback = catalog.value?.current ?? "";
    const ready = catalog.status === "ready" && !!(value || fallback).trim();
    useEffect(() => onReadyChange?.(ready), [onReadyChange, ready]);
    const field = (
      <ModelDiscoveryRecovery
        error={catalog.status === "error" ? catalog.error : undefined}
        loading={catalog.status === "loading"}
        // Its own command can set it up meanwhile.
        retry={() => {
          void setup.check();
          reload();
        }}
        disabled={disabled}
      >
        <ModelPicker
          {...(compact && { compact: true })}
          groupByFamily
          includeDefault={false}
          resetLabel={`Use ${title} default`}
          allowCustomModel
          label={compact ? `${title} model` : "Model"}
          {...(compact && { appearance: appearance ?? "outlined" })}
          {...(appearance === "glass-ghost" && {
            leading: <spec.icon size={18} />,
          })}
          models={catalog.value?.models ?? []}
          value={value}
          defaultModel={fallback}
          defaultLabel={fallback || "Choose model"}
          disabled={disabled}
          loading={catalog.status === "loading"}
          onChange={onChange}
        />
      </ModelDiscoveryRecovery>
    );
    // One child in a row's trailing, so the row keeps its title's width
    // when the error is a sentence: it wraps under the choice instead.
    return compact ? <div className={RECOVERY}>{field}</div> : field;
  }

  /** The thinking level turns run on: the harness's own, or one it offers
   * for the model. */
  function ThinkingField({
    model,
    value,
    compact = false,
    disabled = false,
    onChange,
  }: Readonly<{
    model: string;
    value: string;
    compact?: boolean;
    disabled?: boolean;
    onChange(effort: string): void;
  }>) {
    const checks = useChecks();
    const [efforts, retry] = useRead(
      () => setup.efforts(model),
      `${model.trim()}:${checks}`,
    );
    const failed =
      efforts.status === "error"
        ? `Could not read ${title}'s levels: ${efforts.error}`
        : undefined;
    const levels = efforts.value?.levels ?? [];
    const current = efforts.value?.current;
    const fallback = current ? named(current) : undefined;
    const select = (
      <Select
        label="Thinking"
        variant={compact ? "compact" : "preference"}
        {...(compact && { align: "end" as const })}
        value={value}
        {...(!value
          ? {
              valueLabel: fallback ?? "Default",
              ...(compact && fallback ? { valueSuffix: " · Default" } : {}),
            }
          : {})}
        disabled={disabled}
        {...(failed && !compact ? { description: failed } : {})}
        groups={[
          {
            label: "",
            options: [
              {
                value: "",
                label: fallback ? `${fallback} · Default` : "Default",
              },
              // A saved level the model does not offer, or not yet read.
              ...(value && !levels.includes(value)
                ? [
                    {
                      value,
                      label:
                        efforts.status === "ready"
                          ? `${named(value)} (unavailable)`
                          : named(value),
                    },
                  ]
                : []),
              ...levels.map((level) => ({ value: level, label: named(level) })),
            ],
          },
        ]}
        onValueChange={onChange}
      />
    );
    return compact ? (
      <div className={RECOVERY}>
        <ModelDiscoveryRecovery
          error={failed}
          loading={efforts.status === "loading"}
          retry={retry}
          disabled={disabled}
        >
          {select}
        </ModelDiscoveryRecovery>
      </div>
    ) : (
      select
    );
  }

  function CreateModel({
    config,
    onChange,
    onReadyChange,
    disabled,
    modelAppearance,
  }: AgentCreateProps<Config>) {
    const current = readConfig(config);
    return (
      <ModelField
        compact
        value={current.model}
        appearance={modelAppearance}
        disabled={disabled}
        onReadyChange={onReadyChange}
        onChange={(model) => onChange({ ...current, model, effort: "" })}
      />
    );
  }

  /** Create agent's Thinking row: the harness's levels for the chosen model. */
  function CreateThinking({
    config,
    onChange,
    disabled,
  }: AgentCreateProps<Config>) {
    const current = readConfig(config);
    return (
      <ThinkingField
        compact
        model={current.model}
        value={current.effort}
        disabled={disabled}
        onChange={(effort) => onChange({ ...current, effort })}
      />
    );
  }

  function SettingsTab({
    agent,
    save,
    settingsHost,
    settingsSection,
    settingsContent,
  }: AgentViewProps<Config>) {
    const form = useId();
    const saved = readConfig(agent.config);
    const [draft, setDraft] = useState(saved);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const saveErrorRef = useRef<HTMLParagraphElement>(null);
    useEffect(() => {
      if (error) saveErrorRef.current?.focus();
    }, [error]);
    const configChanged = JSON.stringify(draft) !== JSON.stringify(saved);
    const changed = configChanged || Boolean(settingsHost?.pendingSave);
    const submit = async () => {
      setSaving(true);
      setError("");
      try {
        const workspace = draft.workspace.trim() || DEFAULT_CONFIG.workspace;
        if (!validWorkspace(workspace))
          throw new Error("Enter an absolute or ~/… workspace path.");
        await save({ ...draft, model: draft.model.trim(), workspace });
      } catch (reason) {
        setError(message(reason));
      } finally {
        setSaving(false);
      }
    };
    return (
      <form
        id={form}
        className="grid gap-4 [container-type:inline-size]"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {error && (
          <p
            ref={saveErrorRef}
            tabIndex={-1}
            role="alert"
            className="buzz-field-error"
          >
            {error}
          </p>
        )}
        {settingsSection !== "runtime" && (
          <>
            <SettingsGroup>
              {settingsHost?.typeControl?.(configChanged)}
              <ModelField
                value={draft.model}
                onChange={(model) => setDraft({ ...draft, model, effort: "" })}
              />
              <ThinkingField
                model={draft.model}
                value={draft.effort}
                onChange={(effort) => setDraft({ ...draft, effort })}
              />
            </SettingsGroup>
            <AgentInstructions
              value={draft.instructions}
              disabled={false}
              onChange={(instructions) => setDraft({ ...draft, instructions })}
            />
          </>
        )}
        {settingsSection !== "identity" && (
          <>
            <TestConnection model={draft.model} />
            <Field
              label="Workspace"
              description={`The folder ${title} works in. Use ~/ for your home folder.`}
            >
              <Input
                value={draft.workspace}
                onValueChange={(workspace) => setDraft({ ...draft, workspace })}
              />
            </Field>
            <Select
              label="Session scope"
              description="Choose how your agent uses sessions to keep context."
              variant="preference"
              value={draft.scope}
              groups={SCOPES}
              onValueChange={(value) =>
                setDraft({ ...draft, scope: sessionScope(value) })
              }
            />
          </>
        )}
        <AgentSaveButton form={form} saving={saving} disabled={!changed} />
        {settingsSection !== "identity" && settingsContent}
      </form>
    );
  }

  return {
    ProviderDialogBody,
    Create,
    CreateModel,
    CreateThinking,
    SettingsTab,
  };
}
