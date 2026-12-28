import { Select } from "@kobalte/core/select";

export type FilterOption = { value: string; label: string };

/** A dropdown of the changelog's filters. */
export function FilterSelect(props: {
  label: string;
  options: FilterOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  const selected = () =>
    props.options.find(option => option.value === props.value) ?? props.options[0]!;

  return (
    <Select<FilterOption>
      options={props.options}
      optionValue="value"
      optionTextValue="label"
      value={selected()}
      onChange={option => option && props.onChange(option.value)}
      disallowEmptySelection
      gutter={4}
      sameWidth={false}
      placement="bottom-start"
      itemComponent={itemProps => (
        <Select.Item class="cl-select-item" item={itemProps.item}>
          <Select.ItemLabel>{itemProps.item.rawValue.label}</Select.ItemLabel>
        </Select.Item>
      )}
    >
      <Select.Trigger class="cl-select-trigger" aria-label={`${props.label}: ${selected().label}`}>
        {/* Not Select.Value, which is empty in the prerendered page. */}
        <span>{selected().label}</span>
        <span class="cl-select-icon" aria-hidden="true" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content class="cl-select-content">
          <Select.Listbox class="cl-select-list" />
        </Select.Content>
      </Select.Portal>
    </Select>
  );
}
