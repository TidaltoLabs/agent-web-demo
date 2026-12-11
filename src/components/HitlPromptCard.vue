<script setup lang="ts">
import type { HitlRequestPayload } from "@tidaltolabs/agent-protocol";
import { computed, reactive, watch } from "vue";

const props = defineProps<{
  request: HitlRequestPayload;
}>();

const emit = defineEmits<{
  resolve: [optionId: string, approved: boolean];
  resolveForm: [values: Record<string, unknown>];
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

const formValues = reactive<Record<string, unknown>>({});

watch(
  () => props.request,
  (req) => {
    for (const key of Object.keys(formValues)) {
      delete formValues[key];
    }
    for (const field of req.fields ?? []) {
      const initial = req.initialValues?.[field.name];
      if (initial !== undefined) {
        formValues[field.name] = initial;
      } else if (field.defaultValue !== undefined) {
        formValues[field.name] = field.defaultValue;
      } else if (field.fieldType === "boolean") {
        formValues[field.name] = false;
      } else if (field.fieldType === "number") {
        formValues[field.name] = 0;
      } else if (field.fieldType === "select") {
        formValues[field.name] = field.options?.[0]?.id ?? "";
      } else {
        formValues[field.name] = "";
      }
    }
  },
  { immediate: true }
);

function submitDynamicForm(): void {
  emit("resolveForm", { ...formValues });
}
</script>

<template>
  <section class="hitl-card" data-testid="hitl-card">
    <div class="hitl-badge">人机协同确认（{{ badgeText }}）</div>
    <p class="hitl-prompt">{{ request.prompt }}</p>

    <form v-if="isFormMode" class="hitl-form" data-testid="hitl-form" @submit.prevent="submitDynamicForm">
      <div v-for="field in request.fields" :key="field.name" class="hitl-field">
        <label class="hitl-field-label">
          {{ field.label }}<span v-if="field.required" class="req-mark">*</span>
        </label>

        <select
          v-if="field.fieldType === 'select'"
          v-model="formValues[field.name]"
          class="hitl-input"
          :data-field-name="field.name"
        >
          <option v-for="opt in field.options ?? []" :key="opt.id" :value="opt.id">
            {{ opt.label }}
          </option>
        </select>

        <input
          v-else-if="field.fieldType === 'number'"
          v-model.number="formValues[field.name]"
          type="number"
          class="hitl-input"
          :placeholder="field.placeholder ?? undefined"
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

        <input
          v-else
          v-model="formValues[field.name]"
          type="text"
          class="hitl-input"
          :placeholder="field.placeholder ?? undefined"
          :data-field-name="field.name"
        />
      </div>

      <div class="hitl-options">
        <button type="submit" class="hitl-btn" data-testid="hitl-form-submit" data-option-id="approve">
          {{ request.submitLabel || request.options[0]?.label || "提交表单" }}
        </button>
      </div>
    </form>

    <div v-else class="hitl-options">
      <button
        v-for="opt in request.options"
        :key="opt.id"
        type="button"
        class="hitl-btn"
        :data-option-id="opt.id"
        @click="$emit('resolve', opt.id, opt.id !== 'reject')"
      >
        {{ opt.label }}
      </button>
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
  gap: 8px;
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
.hitl-btn[data-option-id="approve"] {
  background: #d97706;
  color: #fff;
}
</style>
