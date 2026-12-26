import type { ComponentProps } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Bot,
  Eye,
  FileText,
  FolderOpen,
  FolderPlus,
  Layers,
  Package,
  Pencil,
  Smartphone,
  Terminal,
  Wrench,
} from 'lucide-react';
import styles from './DevicesPage.module.css';

type IconProps = ComponentProps<typeof Wrench>;

export function DeviceKindIcon({
  kind,
  className = styles.dvIco,
  size = 18,
  strokeWidth = 1.8,
  ...props
}: IconProps & { kind?: string }) {
  if (kind === 'android-offline') {
    return <FolderOpen size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
  }
  if (kind === 'android') {
    return <Bot size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
  }
  return <Smartphone size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function WrenchIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Wrench size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function AlertTriangleIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <AlertTriangle size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function LayersIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Layers size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function TerminalIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Terminal size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function PackageIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Package size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function FileIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <FileText size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function FolderPlusIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <FolderPlus size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function PencilIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Pencil size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function EyeIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Eye size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function ArrowUpIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <ArrowUp size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}

export function BookOpenIcon({ className = styles.dvIco, size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <BookOpen size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...props} />;
}
