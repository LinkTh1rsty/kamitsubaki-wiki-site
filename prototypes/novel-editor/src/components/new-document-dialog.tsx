import {workbenchText as t} from '@/lib/workbench-copy';
import { useState } from "react";
import { FileText } from "lucide-react";
import {
  documentTemplates,
  type DocumentTemplateType,
} from "@/lib/document-templates";
import { isValidEntityId, slugifyEntityId } from "@/lib/wiki-document";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { ChoiceField, TextField } from "./form-fields";
export function NewDocumentDialog({
  open,
  onOpenChange,
  initialLocale,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialLocale: string;
  onCreate: (type: DocumentTemplateType, locale: string, slug?: string) => void;
}) {
  const [locale, setLocale] = useState(
    ["zh", "ja", "en"].includes(initialLocale) ? initialLocale : "zh",
  );
  const [selectedType, setSelectedType] = useState<DocumentTemplateType>("person");
  const [slug, setSlug] = useState("");
  const isArticle = selectedType === "editorial-article";
  const normalized = slug.trim().toLowerCase();
  const slugValid = !normalized || isValidEntityId(normalized);
  const handleConfirm = (allowEmpty = false) => {
    if (isArticle) {
      onCreate(selectedType, locale, "");
      setSlug("");
      return;
    }
    if (!allowEmpty && !isValidEntityId(normalized)) return;
    onCreate(selectedType, locale, isValidEntityId(normalized) ? normalized : "");
    setSlug("");
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("新建词条")}</DialogTitle>
          <DialogDescription>
            {t("选择词条类型并设定永久 URL 标识（英文/罗马字短名），之后可在属性面板补全详细资料。")}</DialogDescription>
        </DialogHeader>
        <ChoiceField
          label={t("写作语言")}
          value={locale}
          onChange={setLocale}
          options={[
            ["zh", "简体中文"],
            ["ja", "日文"],
            ["en", "英文"],
          ]}
          description={t("繁体页面由简体原文生成，无需重复填写。")}
        />
        <div
          className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3"
          aria-label={t("选择词条类型")}
        >
          {documentTemplates.map((template) => (
            <Button
              key={template.type}
              variant={selectedType === template.type ? "secondary" : "outline"}
              className="h-auto min-h-24 items-start justify-start whitespace-normal p-3 text-left"
              aria-label={t("新建")+t(template.label)}
              aria-pressed={selectedType === template.type}
              onClick={() => {
                setSelectedType(template.type);
                if (template.type === "editorial-article") {
                  onCreate(template.type, locale, "");
                  setSlug("");
                }
              }}
            >
              <FileText className="mt-1 shrink-0" />
              <span>
                <strong className="block">{t(template.label)}</strong>
                <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground">
                  {t(template.description)}
                </span>
              </span>
            </Button>
          ))}
        </div>
        {!isArticle ? (
          <div className="space-y-2 border-t pt-3">
            <TextField
              label={t("永久 ID（URL 短标识）· 提交前必填")}
              value={slug}
              onChange={(value) => setSlug(value.toLowerCase().replace(/\s+/g, "-"))}
              placeholder={t("例如 tobia 或 kaf-new-song")}
              description={t("仅支持小写英文、数字和短横线（禁止使用 local- 前缀），创建后将作为词条固定路径。")}
            />
            {normalized && !slugValid ? (
              <p role="alert" className="text-xs text-destructive">
                {normalized.startsWith("local-")
                  ? t("永久 ID 不能以 local- 开头，请使用英文或罗马字短标识。")
                  : t("格式无效：仅允许小写字母、数字与单个连字符，例如 tobia。")}
                {slugifyEntityId(normalized) && !slugifyEntityId(normalized).startsWith("local-") ? (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="underline"
                      onClick={() => setSlug(slugifyEntityId(normalized))}
                    >
                      {t("改为")} {slugifyEntityId(normalized)}
                    </button>
                  </>
                ) : null}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => handleConfirm(true)}>
                {t("暂不填写，先写正文")}
              </Button>
              <Button
                type="button"
                disabled={!isValidEntityId(normalized)}
                onClick={() => handleConfirm(false)}
              >
                {t("创建词条")}
              </Button>
            </div>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {t("草稿自动保存在当前浏览器中。提交审核前，可以继续补全资料。")}</p>
      </DialogContent>
    </Dialog>
  );
}
