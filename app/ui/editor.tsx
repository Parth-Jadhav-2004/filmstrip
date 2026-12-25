import {
  createElement,
  type ComponentProps,
  type ReactNode,
  type ElementType,
} from "react";
import { Button } from "./button";
import { Input } from "./input";
import { Label } from "./label";
import { Checkbox as Check } from "./checkbox";
import { Slider as Range } from "./slider";
import {
  Select as Choice,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";
import { Textarea as Area } from "./textarea";
export function Textarea({
  label,
  ...props
}: ComponentProps<"textarea"> & { label: string }) {
  return (
    <Label className="field">
      {label}
      <Area {...props} />
    </Label>
  );
}
export { Separator as Divider } from "./separator";
export function Box({
  component = "div",
  ...props
}: ComponentProps<"div"> & { component?: ElementType }) {
  return createElement(component, props);
}
export const Text = Box;
export const Image = "img",
  Anchor = "a";
export function Title({
  order,
  children,
}: {
  order: number;
  children: ReactNode;
}) {
  return createElement("h" + order, {}, children);
}
export function ToolButton(props: ComponentProps<"button">) {
  return <Button variant="ghost" size="bare" {...props} />;
}
export function TextInput({
  label,
  ...props
}: ComponentProps<"input"> & { label?: string }) {
  const input = <Input {...props} />;
  return label ? (
    <Label className="field">
      {label}
      {input}
    </Label>
  ) : (
    input
  );
}
export function Select({
  data,
  value,
  onChange,
  label,
  className,
  disabled,
  ...props
}: {
  data: (string | { label: string; value: string })[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
  leftSection?: ReactNode;
}) {
  return (
    <div className={className}>
      {label && <span className="fieldTitle">{label}</span>}
      <Choice value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger aria-label={props["aria-label"] || label}>
          {props.leftSection}
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {data.map((opt) =>
            typeof opt === "string" ? (
              <SelectItem key={opt} value={opt}>
                {opt}
              </SelectItem>
            ) : (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ),
          )}
        </SelectContent>
      </Choice>
    </div>
  );
}
export function Checkbox({
  checked,
  label,
  onChange,
  disabled,
  ...props
}: {
  checked: boolean;
  label?: string;
  onChange: () => void;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <Label className="checkField">
      <Check
        aria-label={props["aria-label"]}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      {label}
    </Label>
  );
}
export function Slider({
  thumbLabel,
  value,
  onChange,
  ...props
}: {
  thumbLabel: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <Range
      {...props}
      aria-label={thumbLabel}
      value={[value]}
      onValueChange={([v]) => onChange(v)}
    />
  );
}
export function ColorInput({
  label,
  onChange,
  ...props
}: {
  label: string;
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  onChange: (color: string) => void;
}) {
  return (
    <Label className="field">
      {label}
      <Input
        type="color"
        {...props}
        onChange={(e) => onChange(e.target.value)}
      />
    </Label>
  );
}
