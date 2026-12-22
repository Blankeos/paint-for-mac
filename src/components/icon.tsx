import { FLUENT_ICONS, type IconName } from './fluent-icons';

export type { IconName };

type IconProps = {
  name: IconName;
  size?: number;
  class?: string;
};

/**
 * Fluent UI System Icons (24px regular, MIT) rendered from a bundled Iconify snapshot.
 * All icons share the same 24px grid and regular outline weight.
 */
export function Icon(props: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={props.size ?? 20}
      height={props.size ?? 20}
      viewBox="0 0 24 24"
      aria-hidden="true"
      class={props.class}
      innerHTML={FLUENT_ICONS[props.name]}
    />
  );
}
