<script setup lang="ts">
import type { HitlAction, HitlRequestPayload } from "@tidaltolabs/agent-protocol";
import { computed, reactive, ref, watch } from "vue";

export type HitlActionKind = HitlAction;

const props = defineProps<{
  request: HitlRequestPayload;
}>();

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

// 遵守 C17 防卡死契约：默认开启自定义输入出口，仅当显式传入 false 时隐藏
const showCustomInput = computed(() => props.request.allowCustomInput !== false);
// 当 metadata.revisionsExhausted=true 或 options 显式不含 revise 时，隐藏「按意见调整」按钮
const canRevise = computed(() => {
  if (!showCustomInput.value) return false;
  if (props.request.metadata?.revisionsExhausted === true) return false;
  const opts = props.request.options ?? [];
  return opts.length === 0 || opts.some((o) => o.id === "revise");
});
const customInputLabel = computed(() => props.request.customInputLabel || "其他补充或修改意见");
const customInputPlaceholder = computed(
  () => props.request.customInputPlaceholder || "若预设选项不符合需求，请直接输入调整要求"
);

const formValues = reactive<Record<string, unknown>>({});
const fieldCustomDraft = reactive<Record<string, string>>({});
const multiSelectedIds = ref<string[]>([]);
const customInput = ref<string>("");

watch(
  () => props.request,
  (req) => {
    customInput.value = "";
    multiSelectedIds.value = [];
    for (const key of Object.keys(formValues)) {
      delete formValues[key];
    }
    for (const key of Object.keys(fieldCustomDraft)) {
      delete fieldCustomDraft[key];
    }
    for (const field of req.fields ?? []) {
      const initial = req.initialValues?.[field.name];
      if (initial !== undefined) {
        formValues[field.name] = Array.isArray(initial) ? [...initial] : initial;
      } else if (field.defaultValue !== undefined) {
        formValues[field.name] = Array.isArray(field.defaultValue) ? [...field.defaultValue] : field.defaultValue;
      } else if (field.fieldType === "boolean") {
        formValues[field.name] = false;
      } else if (field.fieldType === "number") {
        formValues[field.name] = 0;
      } else if (field.fieldType === "multiselect") {
        formValues[field.name] = (field.options ?? []).map((o) => o.id);
      } else if (field.fieldType === "select") {
        formValues[field.name] = field.options?.[0]?.id ?? "";
      } else {
        formValues[field.name] = "";
      }
    }
  },
  { immediate: true }
);

function toggleMultiSelectOption(fieldName: string, optionId: string, checked: boolean): void {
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
  const raw = (fieldCustomDraft[fieldName] ?? "").trim();
  if (!raw) return;
  if (isMulti) {
    toggleMultiSelectOption(fieldName, raw, true);
  } else {
    formValues[fieldName] = raw;
  }
  fieldCustomDraft[fieldName] = "";
}

function submitDynamicForm(action: HitlActionKind = "confirm"): void {
  const trimmed = customInput.value.trim();
  const effectiveAction: HitlActionKind = action === "confirm" && trimmed ? "revise" : action;
  emit("resolveForm", { ...formValues }, effectiveAction, trimmed || undefined);
}

function handleOptionClick(optionId: string): void {
  const trimmed = customInput.value.trim();
  const targetOption = (props.request.options ?? []).find((o) => o.id === optionId);
  const metaAction = targetOption?.metadata?.action as HitlAction | undefined;
  const isCancelOption = metaAction === "cancel" || optionId === "reject" || optionId === "cancel";
  if (isCancelOption) {
    emit("resolve", optionId, false, "cancel", trimmed || undefined);
    return;
  }
  const resolvedAction: HitlAction =
    metaAction ?? (optionId === "revise" || Boolean(trimmed) ? "revise" : "confirm");
  emit("resolve", optionId, true, resolvedAction, trimmed || undefined);
}

function toggleOptionMultiSelect(optionId: string, checked: boolean): void {
  const next = new Set(multiSelectedIds.value);
  if (checked) {
    next.add(optionId);
  } else {
    next.delete(optionId);
  }
  multiSelectedIds.value = Array.from(next);
}

function submitOptionMultiSelect(): void {
  const trimmed = customInput.value.trim();
  const ids = [...multiSelectedIds.value];
  if (ids.length === 0 && !trimmed) return;
  emit("resolveMulti", ids, true, trimmed ? "revise" : "confirm", trimmed || undefined);
}

function submitCustomOption(): void {
  const trimmed = customInput.value.trim();
  if (!trimmed) return;
  emit("resolve", "custom", true, "revise", trimmed);
}
</script>

<template>
  <section class="hitl-card" data-testid="hitl-card">
    <div class="hitl-badge">人机协同确认（{{ badgeText }}）</div>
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
              :data-field-custom="field.name"
              placeholder="或输入自定义选项值"
            />
            <button type="button" class="hitl-btn" @click="applyCustomFieldValue(field.name, false)">使用</button>
          </div>
        </div>

        <input
          v-else-if="field.fieldType === 'number'"
          v-model.number="formValues[field.name]"
          type="number"
          class="hitl-input"
          :placeholder="field.placeholder ?? undefined"
          :data-field-name="field.name"
        />

        <input
          v-else-if="field.fieldType === 'date'"
          v-model="formValues[field.name]"
          type="date"
          class="hitl-input"
          :data-field-name="field.name"
        />

        <label v-else-if="field.fieldType === 'boolean'" class="hitl-checkbox">
          <input
            v-model="formValues[field.name]"
            type="checkbox"
            :data-field-name="field.name"
          />
          <span>{{ field.description || "启用" }}</span>
        </label>

        <textarea
          v-else-if="field.fieldType === 'textarea'"
          v-model="formValues[field.name] as string"
          rows="2"
          class="hitl-input"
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
              :data-field-custom="field.name"
              placeholder="追加自定义项"
            />
            <button type="button" class="hitl-btn" @click="applyCustomFieldValue(field.name, true)">追加</button>
          </div>
        </div>

        <input
          v-else
          v-model="formValues[field.name]"
          type="text"
          class="hitl-input"
          :placeholder="field.placeholder ?? undefined"
          :data-field-name="field.name"
        />
      </div>

      <div v-if="showCustomInput" class="hitl-field hitl-custom-box">
        <label class="hitl-field-label">{{ customInputLabel }}</label>
        <input
          v-model="customInput"
          type="text"
          class="hitl-input"
          data-testid="hitl-custom-input"
          :placeholder="customInputPlaceholder"
        />
      </div>

      <div class="hitl-options">
        <button type="submit" class="hitl-btn hitl-btn-primary" data-testid="hitl-form-submit">
          {{ request.submitLabel || request.options[0]?.label || "提交表单" }}
        </button>
        <button
          v-if="canRevise"
          type="button"
          class="hitl-btn"
          data-testid="hitl-form-revise"
          data-option-id="revise"
          @click="submitDynamicForm('revise')"
        >
          按意见调整
        </button>
        <button
          type="button"
          class="hitl-btn hitl-btn-cancel"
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
          :disabled="multiSelectedIds.length === 0 && !customInput.trim()"
          @click="submitOptionMultiSelect"
        >
          {{ request.submitLabel || "确认所选" }}
        </button>
        <button
          type="button"
          class="hitl-btn hitl-btn-cancel"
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
          data-testid="hitl-custom-input"
          :placeholder="customInputPlaceholder"
        />
        <button
          type="button"
          class="hitl-btn"
          data-testid="hitl-custom-submit"
          :disabled="!customInput.trim()"
          @click="submitCustomOption"
        >
          提交自定义意见
        </button>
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
.hitl-badge {
  font-size: 12px;
  font-weight: 600;
  color: #b45309;
  margin-bottom: 6px;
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
.hitl-btn-primary {
  background: #d97706;
  color: #fff;
}
</style>
