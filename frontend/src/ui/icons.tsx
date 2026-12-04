import type { ComponentProps } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowUpToLine,
  AudioLines,
  Award,
  BarChart2,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Film,
  Folder,
  FolderArchive,
  FolderInput,
  Gamepad2,
  Gem,
  Heart,
  Home,
  Image as LucideImage,
  Info,
  Moon,
  MoreHorizontal,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Shirt,
  SlidersHorizontal,
  Smartphone,
  Spade,
  Sparkles,
  Square,
  Store,
  Sun,
  Trash2,
  TrendingUp,
  Type,
  Upload,
  User,
  Users,
  X,
  Zap,
  Dices,
} from 'lucide-react';

export type IconProps = ComponentProps<typeof Home>;

export function NavHomeIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Home size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavReplaysIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Dices size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavSpeedhackIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Zap size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavModsIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Puzzle size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavWorkshopIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Sparkles size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavSkinsIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Shirt size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavProfilesIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Users size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavAccountIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <User size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavHubIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Gamepad2 size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavDevicesIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Smartphone size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function NavSettingsIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Settings size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function PlayIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Play size={size} strokeWidth={strokeWidth} fill="currentColor" aria-hidden="true" {...props} />;
}

export function StopIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Square size={size} strokeWidth={strokeWidth} fill="currentColor" aria-hidden="true" {...props} />;
}

export function ChevronDownIcon({ size = 16, strokeWidth = 2, ...props }: IconProps) {
  return <ChevronDown size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function ChevronRightIcon({ size = 16, strokeWidth = 2, ...props }: IconProps) {
  return <ChevronRight size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function FolderIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Folder size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function PhoneIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Smartphone size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function CheckIcon({ size = 16, strokeWidth = 2, ...props }: IconProps) {
  return <Check size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function PlusIcon({ size = 16, strokeWidth = 2, ...props }: IconProps) {
  return <Plus size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function SearchIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Search size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function BookIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <BookOpen size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function ExternalLinkIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <ExternalLink size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function SlidersIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <SlidersHorizontal size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function TrashIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Trash2 size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function RefreshIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <RefreshCw size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function InfoIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Info size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function DownloadIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Download size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function CloseIcon({ size = 16, strokeWidth = 2, ...props }: IconProps) {
  return <X size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function SunIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Sun size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function MoonIcon({ size = 20, strokeWidth = 1.8, ...props }: IconProps) {
  return <Moon size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function CopyIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Copy size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function ShieldIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <ShieldCheck size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function ArrowLeftIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <ArrowLeft size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function UpgradeIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <ArrowUpToLine size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function ArchiveIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Archive size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function RestoreIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <RotateCcw size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function ImportIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <FolderInput size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function BarChartIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <BarChart2 size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function UsersIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Users size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function TimelineIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <TrendingUp size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function DiamondIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Gem size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function StorefrontIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Store size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function CodeIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Code2 size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function AwardIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Award size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function UploadIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Upload size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function MoreHorizontalIcon({ size = 16, strokeWidth = 2, ...props }: IconProps) {
  return <MoreHorizontal size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function DotIcon({ size = 14, strokeWidth = 2, ...props }: IconProps) {
  return <CircleDot size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function PlayingCardsIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Spade size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function GraphicEqIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <AudioLines size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function FolderZipIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <FolderArchive size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function FontDownloadIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Type size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function WallpaperIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <LucideImage size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function HeartIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Heart size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}

export function FilmIcon({ size = 16, strokeWidth = 1.8, ...props }: IconProps) {
  return <Film size={size} strokeWidth={strokeWidth} aria-hidden="true" {...props} />;
}
