<script setup lang="ts">
import type { HitlAction, HitlFormField, HitlRequestPayload } from "@tidaltolabs/agent-protocol";
import {
  createInitialHitlFormValues,
  getHitlRevisionMeta,
  stripProtectedHitlKeys,
  validateHitlFormValues,
} from "@tidaltolabs/agent-state";
import { computed, reactive, ref, watch } from "vue";

export type HitlActionKind = HitlAction;

const props = withDefaults(
  defineProps<{
    request: HitlRequestPayload;
    resolved?: boolean;
    disabled?: boolean;
    resolvedSummary?: string;
  }>(),
  {
    resolved: false,
    disabled: false,
    resolvedSummary: "",
  }
);

const emit = defineEmits<{
  resolve: [optionId: string, approved: boolean, action?: HitlActionKind, customInput?: string];
  resolveMulti: [optionIds: string[], approved: boolean, action?: HitlActionKind, customInput?: string];
  resolveForm: [values: Record<string, unknown>, action?: HitlActionKind, customInput?: string];
}>();

const KIND_LABELS: Record<HitlRequestPayload["kind"], string> = {
  approval: "高风险操作审批",
  clarification: "交互澄清",
  disambiguation: "实体与指标消歧",
  form: "结构化表单确认",
};

const revMeta = computed(() => getHitlRevisionMeta(props.request));
const isLocked = computed(() => Boolean(props.resolved) || Boolean(props.disabled));
const detailsExpanded = ref<boolean>(false);

const badgeText = computed(() => {
  const label = KIND_LABELS[props.request.kind] ?? "交互确认";
  if (props.request.kind === "disambiguation" && props.request.entityType) {
    return `${label} · ${props.request.entityType}`;
  }
  return label;
});

const isFormMode = computed(
  () => props.request.kind === "form" && Array.isArray(props.request.fields) && props.request.fields.length > 0
);

// 遵守 C17 防卡死契约：默认开启自定义输入出口，仅当显式传入 false 或修订上限已耗尽时隐藏
const showCustomInput = computed(
  () => props.request.allowCustomInput !== false && !revMeta.value.revisionsExhausted
);
const canRevise = computed(() => {
  if (!showCustomInput.value) return false;
  const opts = props.request.options ?? [];
  return opts.length === 0 || opts.some((o) => o.id === "revise");
});
const customInputLabel = computed(() => props.request.customInputLabel || "其他补充或修改意见");
const customInputPlaceholder = computed(
  () => props.request.customInputPlaceholder || "若预设选项不符合需求，请直接输入调整要求"
);

const formValues = reactive<Record<string, unknown>>({});
const fieldCustomDraft = reactive<Record<string, string>>({});
const validationErrors = ref<Record<string, string>>({});
const multiSelectedIds = ref<string[]>([]);
const customInput = ref<string>("");

watch(
  () => props.request,
  (req) => {
    customInput.value = "";
    multiSelectedIds.value = [];
    validationErrors.value = {};
    detailsExpanded.value = false;
    for (const key of Object.keys(formValues)) {
      delete formValues[key];
    }
    for (const key of Object.keys(fieldCustomDraft)) {
      delete fieldCustomDraft[key];
    }
    const initialized = createInitialHitlFormValues(req);
    for (const [k, v] of Object.entries(initialized)) {
      formValues[k] = Array.isArray(v) ? [...v] : v;
    }
  },
  { immediate: true }
);

function toggleMultiSelectOption(fieldName: string, optionId: string, checked: boolean): void {
  if (isLocked.value) return;
  const cur = Array.isArray(formValues[fieldName]) ? [...(formValues[fieldName] as string[])] : [];
  if (checked && !cur.includes(optionId)) {
    cur.push(optionId);
  } else if (!checked) {
    const idx = cur.indexOf(optionId);
    if (idx >= 0) cur.splice(idx, 1);
  }
  formValues[fieldName] = cur;
}

function applyCustomFieldValue(fieldName: string, isMulti: boolean): void {
  if (isLocked.value) return;
  const raw = (fieldCustomDraft[fieldName] ?? "").trim();
  if (!raw) return;
  if (isMulti) {
    toggleMultiSelectOption(fieldName, raw, true);
  } else {
    formValues[fieldName] = raw;
  }
  fieldCustomDraft[fieldName] = "";
}

/** 解析多行文本域行数，优先读取字段 `metadata.rows`，默认 `4` 行。 */
function resolveTextareaRows(field: HitlFormField): number {
  const withMeta = field as HitlFormField & { metadata?: Record<string, unknown> };
  const rawRows = withMeta.metadata?.rows;
  if (typeof rawRows === "number" && Number.isFinite(rawRows) && rawRows >= 1) {
    return Math.min(20, Math.round(rawRows));
  }
  return 4;
}

function submitDynamicForm(action: HitlActionKind = "confirm"): void {
  if (isLocked.value) return;
  const trimmed = customInput.value.trim();
  // 取消不受校验阻断；修订次数耗尽时禁止确认动作被 customInput 偷偷转回 revise（C17 防死锁）
  if (action !== "cancel") {
    const errors = validateHitlFormValues(props.request, formValues);
    validationErrors.value = errors;
    if (Object.keys(errors).length > 0) {
      return;
    }
  } else {
    validationErrors.value = {};
  }
  const effectiveAction: HitlActionKind =
    action === "confirm" && trimmed && !revMeta.value.revisionsExhausted ? "revise" : action;
  const safeCustom =
    effectiveAction === "confirm" && revMeta.value.revisionsExhausted ? undefined : trimmed || undefined;
  const cleanedValues = stripProtectedHitlKeys({ ...formValues }, props.request);
  emit("resolveForm", cleanedValues, effectiveAction, safeCustom);
}

function handleOptionClick(optionId: string): void {
  if (isLocked.value) return;
  const trimmed = customInput.value.trim();
  const targetOption = (props.request.options ?? []).find((o) => o.id === optionId);
  const metaAction = targetOption?.metadata?.action as HitlAction | undefined;
  const isCancelOption = metaAction === "cancel" || optionId === "reject" || optionId === "cancel";
  if (isCancelOption) {
    emit("resolve", optionId, false, "cancel", trimmed || undefined);
    return;
  }
  const wantsRevise =
    metaAction === "revise" || (!revMeta.value.revisionsExhausted && (optionId === "revise" || Boolean(trimmed)));
  const resolvedAction: HitlAction = metaAction ?? (wantsRevise ? "revise" : "confirm");
  const safeCustom =
    resolvedAction === "confirm" && revMeta.value.revisionsExhausted ? undefined : trimmed || undefined;
  // 与后端 schemas.py 对齐：仅 confirm 动作传 approved=true，revise/cancel 一律传 false
  emit("resolve", optionId, resolvedAction === "confirm", resolvedAction, safeCustom);
}

function toggleOptionMultiSelect(optionId: string, checked: boolean): void {
  if (isLocked.value) return;
  const next = new Set(multiSelectedIds.value);
  if (checked) {
    next.add(optionId);
  } else {
    next.delete(optionId);
  }
  multiSelectedIds.value = Array.from(next);
}

function submitOptionMultiSelect(): void {
  if (isLocked.value) return;
  const trimmed = customInput.value.trim();
  const ids = [...multiSelectedIds.value];
  if (ids.length === 0 && !trimmed) return;
  const act: HitlAction = trimmed && !revMeta.value.revisionsExhausted ? "revise" : "confirm";
  const safeCustom = act === "confirm" && revMeta.value.revisionsExhausted ? undefined : trimmed || undefined;
  // 与后端 schemas.py 对齐：仅 confirm 动作传 approved=true，revise 一律传 false
  emit("resolveMulti", ids, act === "confirm", act, safeCustom);
}

function submitCustomOption(): void {
  if (isLocked.value || !showCustomInput.value) return;
  const trimmed = customInput.value.trim();
  if (!trimmed) return;
  // 与后端 schemas.py 对齐：自定义修订意见动作 revise 必须传 approved=false
  emit("resolve", "custom", false, "revise", trimmed);
}
</script>

<template>
  <section class="hitl-card" :class="{ 'hitl-card-resolved': resolved }" data-testid="hitl-card">
    <div v-if="resolved" class="hitl-resolved-bar" data-testid="hitl-resolved-bar">
      <div class="hitl-resolved-summary">
        <span class="hitl-resolved-tag">已确认</span>
        <span>{{ resolvedSummary || "该交互确认已完成" }}</span>
      </div>
      <button
        type="button"
        class="hitl-mini-toggle"
        data-testid="hitl-resolved-toggle"
        @click="detailsExpanded = !detailsExpanded"
      >
        {{ detailsExpanded ? "收起详情" : "展开查看详情" }}
      </button>
    </div>

    <div v-show="!resolved || detailsExpanded" class="hitl-body">
      <div class="hitl-header-row">
        <div class="hitl-badge">人机协同确认（{{ badgeText }}）</div>
        <span
          v-if="revMeta.roundNum > 1 || isFormMode || revMeta.revisionsExhausted || revMeta.maxRevisions === 0"
          class="hitl-round-badge"
          data-testid="hitl-round-badge"
        >
          <template v-if="revMeta.maxRevisions === 0">单轮确认（不可修订，请直接确认或取消）</template>
          <template v-else>
            第 {{ revMeta.roundNum }} / {{ Math.max(revMeta.roundNum, revMeta.maxRevisions) }} 轮
            <template v-if="revMeta.revisionsExhausted">（已达修订上限，请直接确认或取消）</template>
          </template>
        </span>
      </div>
      <p class="hitl-prompt">{{ request.prompt }}</p>

      <form v-if="isFormMode" class="hitl-form" data-testid="hitl-form" @submit.prevent="submitDynamicForm('confirm')">
        <div v-for="field in request.fields" :key="field.name" class="hitl-field">
          <label class="hitl-field-label">
            {{ field.label }}<span v-if="field.required" class="req-mark">*</span>
          </label>

          <div v-if="field.fieldType === 'select'" class="hitl-select-wrap">
            <select
              v-model="formValues[field.name]"
              class="hitl-input"
              :disabled="isLocked"
              :data-field-name="field.name"
            >
              <option v-for="opt in field.options ?? []" :key="opt.id" :value="opt.id">
                {{ opt.label }}
              </option>
              <option
                v-if="
                  field.allowCustom &&
                  typeof formValues[field.name] === 'string' &&
                  formValues[field.name] &&
                  !(field.options ?? []).some((o) => o.id === formValues[field.name])
                "
                :value="formValues[field.name]"
              >
                {{ formValues[field.name] }}（自定义）
              </option>
            </select>
            <div v-if="field.allowCustom" class="hitl-custom-row">
              <input
                v-model="fieldCustomDraft[field.name]"
                type="text"
                class="hitl-input hitl-custom-inline"
                :disabled="isLocked"
                :data-field-custom="field.name"
                placeholder="或输入自定义选项值"
              />
              <button
                type="button"
                class="hitl-btn"
                :disabled="isLocked"
                @click="applyCustomFieldValue(field.name, false)"
              >
                使用
              </button>
            </div>
          </div>

          <input
            v-else-if="field.fieldType === 'number'"
            :value="formValues[field.name] ?? ''"
            type="number"
            class="hitl-input"
            :disabled="isLocked"
            :placeholder="field.placeholder ?? undefined"
            :data-field-name="field.name"
            @input="
              formValues[field.name] =
                ($event.target as HTMLInputElement).value === ''
                  ? null
                  : Number(($event.target as HTMLInputElement).value)
            "
          />

          <input
            v-else-if="field.fieldType === 'date'"
            v-model="formValues[field.name]"
            type="date"
            class="hitl-input"
            :disabled="isLocked"
            :data-field-name="field.name"
          />

          <label v-else-if="field.fieldType === 'boolean'" class="hitl-checkbox">
            <input
              v-model="formValues[field.name]"
              type="checkbox"
              :disabled="isLocked"
              :data-field-name="field.name"
            />
            <span>{{ field.description || "启用" }}</span>
          </label>

          <textarea
            v-else-if="field.fieldType === 'textarea'"
            v-model="formValues[field.name] as string"
            :rows="resolveTextareaRows(field)"
            class="hitl-input hitl-textarea"
            :disabled="isLocked"
            :placeholder="field.placeholder ?? undefined"
            :data-field-name="field.name"
          />

          <div
            v-else-if="field.fieldType === 'multiselect'"
            class="hitl-multiselect-wrap"
            :data-field-name="field.name"
          >
            <div class="hitl-multiselect">
              <label v-for="opt in field.options ?? []" :key="opt.id" class="hitl-checkbox">
                <input
                  type="checkbox"
                  :value="opt.id"
                  :disabled="isLocked"
                  :checked="Array.isArray(formValues[field.name]) && (formValues[field.name] as string[]).includes(opt.id)"
                  :data-multi-option="opt.id"
                  @change="toggleMultiSelectOption(field.name, opt.id, ($event.target as HTMLInputElement).checked)"
                />
                <span>{{ opt.label }}</span>
              </label>
              <label
                v-for="customVal in (Array.isArray(formValues[field.name])
                  ? (formValues[field.name] as string[]).filter((v) => !(field.options ?? []).some((o) => o.id === v))
                  : [])"
                :key="`custom_${customVal}`"
                class="hitl-checkbox"
              >
                <input
                  type="checkbox"
                  :value="customVal"
                  checked
                  :disabled="isLocked"
                  :data-multi-option="customVal"
                  @change="toggleMultiSelectOption(field.name, customVal, ($event.target as HTMLInputElement).checked)"
                />
                <span>{{ customVal }}（自定义）</span>
              </label>
            </div>
            <div v-if="field.allowCustom" class="hitl-custom-row">
              <input
                v-model="fieldCustomDraft[field.name]"
                type="text"
                class="hitl-input hitl-custom-inline"
                :disabled="isLocked"
                :data-field-custom="field.name"
                placeholder="追加自定义项"
              />
              <button
                type="button"
                class="hitl-btn"
                :disabled="isLocked"
                @click="applyCustomFieldValue(field.name, true)"
              >
                追加
              </button>
            </div>
          </div>

          <input
            v-else
            v-model="formValues[field.name]"
            type="text"
            class="hitl-input"
            :disabled="isLocked"
            :placeholder="field.placeholder ?? undefined"
            :data-field-name="field.name"
          />

          <span v-if="validationErrors[field.name]" class="hitl-field-error" :data-field-error="field.name">
            {{ validationErrors[field.name] }}
          </span>
        </div>

        <div v-if="showCustomInput" class="hitl-field hitl-custom-box">
          <label class="hitl-field-label">{{ customInputLabel }}</label>
          <input
            v-model="customInput"
            type="text"
            class="hitl-input"
            :disabled="isLocked"
            data-testid="hitl-custom-input"
            :placeholder="customInputPlaceholder"
          />
        </div>

        <div class="hitl-options">
          <button
            type="submit"
            class="hitl-btn hitl-btn-primary"
            :disabled="isLocked"
            data-testid="hitl-form-submit"
          >
            {{ request.submitLabel || request.options[0]?.label || "提交表单" }}
          </button>
          <button
            v-if="canRevise"
            type="button"
            class="hitl-btn"
            :disabled="isLocked"
            data-testid="hitl-form-revise"
            data-option-id="revise"
            @click="submitDynamicForm('revise')"
          >
            按意见调整
          </button>
          <button
            type="button"
            class="hitl-btn hitl-btn-cancel"
            :disabled="isLocked"
            data-testid="hitl-form-cancel"
            data-option-id="cancel"
            @click="submitDynamicForm('cancel')"
          >
            取消
          </button>
        </div>
      </form>

      <div v-else class="hitl-option-panel">
        <div v-if="request.multiSelect" class="hitl-multiselect" data-testid="hitl-option-multiselect">
          <label v-for="opt in request.options" :key="opt.id" class="hitl-checkbox">
            <input
              type="checkbox"
              :value="opt.id"
              :disabled="isLocked"
              :checked="multiSelectedIds.includes(opt.id)"
              :data-option-checkbox="opt.id"
              @change="toggleOptionMultiSelect(opt.id, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ opt.label }}</span>
          </label>
          <button
            type="button"
            class="hitl-btn hitl-btn-primary"
            data-testid="hitl-multi-submit"
            :disabled="isLocked || (multiSelectedIds.length === 0 && !customInput.trim())"
            @click="submitOptionMultiSelect"
          >
            {{ request.submitLabel || "确认所选" }}
          </button>
          <button
            type="button"
            class="hitl-btn hitl-btn-cancel"
            :disabled="isLocked"
            data-testid="hitl-multi-cancel"
            @click="emit('resolve', 'cancel', false, 'cancel', customInput.trim() || undefined)"
          >
            取消
          </button>
        </div>
        <div v-else class="hitl-options">
          <button
            v-for="(opt, idx) in request.options"
            :key="opt.id"
            type="button"
            class="hitl-btn"
            :disabled="isLocked"
            :class="{
              'hitl-btn-primary':
                opt.id === 'approve' || opt.id === 'confirm' || (idx === 0 && opt.id !== 'reject' && opt.id !== 'cancel'),
              'hitl-btn-cancel': opt.id === 'reject' || opt.id === 'cancel',
            }"
            :data-option-id="opt.id"
            @click="handleOptionClick(opt.id)"
          >
            {{ opt.label }}
          </button>
        </div>

        <div v-if="showCustomInput" class="hitl-custom-row">
          <input
            v-model="customInput"
            type="text"
            class="hitl-input hitl-custom-inline"
            :disabled="isLocked"
            data-testid="hitl-custom-input"
            :placeholder="customInputPlaceholder"
          />
          <button
            type="button"
            class="hitl-btn"
            data-testid="hitl-custom-submit"
            :disabled="isLocked || !customInput.trim()"
            @click="submitCustomOption"
          >
            提交自定义意见
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hitl-card {
  border: 1px solid #f59e0b;
  background: #fffbeb;
  border-radius: 8px;
  padding: 12px;
  margin: 12px 0;
}
.hitl-card-resolved {
  border-color: #cbd5e1;
  background: #f8fafc;
}
.hitl-resolved-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #334155;
}
.hitl-resolved-summary {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hitl-resolved-tag {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 4px;
  background: #dcfce7;
  color: #166534;
}
.hitl-mini-toggle {
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #334155;
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 12px;
  cursor: pointer;
}
.hitl-header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 6px;
}
.hitl-badge {
  font-size: 12px;
  font-weight: 600;
  color: #b45309;
}
.hitl-round-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #fef3c7;
  color: #92400e;
  font-weight: 600;
}
.hitl-prompt {
  margin: 0 0 10px;
  font-size: 14px;
  color: #451a03;
}
.hitl-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.hitl-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hitl-field-label {
  font-size: 12px;
  font-weight: 600;
  color: #78350f;
}
.hitl-field-error {
  font-size: 12px;
  color: #dc2626;
}
.req-mark {
  color: #dc2626;
  margin-left: 2px;
}
.hitl-input {
  padding: 6px 8px;
  border: 1px solid #fcd34d;
  border-radius: 6px;
  background: #fff;
  font-size: 13px;
}
.hitl-textarea {
  resize: vertical;
  font-family: inherit;
}
.hitl-checkbox {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: #451a03;
}
.hitl-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.hitl-multiselect {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.hitl-option-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.hitl-custom-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.hitl-custom-inline {
  flex: 1;
}
.hitl-btn-cancel {
  border-color: #94a3b8;
  color: #475569;
}
.hitl-btn {
  padding: 6px 14px;
  border-radius: 6px;
  border: 1px solid #d97706;
  background: #fff;
  color: #92400e;
  cursor: pointer;
  font-weight: 600;
}
.hitl-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.hitl-btn-primary {
  background: #d97706;
  color: #fff;
}
</style>
