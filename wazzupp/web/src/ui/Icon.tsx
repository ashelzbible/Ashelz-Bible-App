import type { CSSProperties } from 'react';
import {
  Archive, ArrowLeft, AtSign, Ban, BarChart3, Bell, BellOff, Bold, BookmarkCheck, Calendar, Camera, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, Circle, CircleDashed, Clock, Copy, Download,
  Eye, EyeOff, File, FileText, Forward, Globe, Hash, Headphones, HelpCircle, Image, Info, Languages, Link2, Lock, LogOut, MapPin, Megaphone, MessageSquare, MessageSquarePlus, Mic, MicOff, Monitor, MonitorUp, MoreVertical,
  Paintbrush, Palette, Paperclip, Pause, Pencil, Phone, PhoneCall, PhoneIncoming, PhoneMissed, PhoneOff, PhoneOutgoing, Pin, PinOff, Play, Plus, QrCode, Reply, Search, Send, Settings, Share2, Shield, ShieldCheck, SlidersHorizontal, Smartphone,
  Smile, Star, StickyNote, Sun, Moon, Trash2, Undo2, User, UserPlus, Users, Video, VideoOff, Volume2, X, Tablet, Laptop, Folder, Filter, RefreshCw, KeyRound, Flag, Edit3, Radio, SwitchCamera, ListChecks, Cloud, HardDrive, Database, Sparkles, Wifi, WifiOff, Mail, Gauge, Home, ArrowDownLeft, ArrowUpRight, Zap, ZapOff, Wand2, Square, Grip, Heart, CalendarDays, ImagePlus, PenLine, Disc3, CalendarClock, Keyboard, Delete, Sticker, Crop, Music, AlignCenter
} from 'lucide-react';

const MAP = {
  archive: Archive, back: ArrowLeft, mention: AtSign, ban: Ban, 'bar-chart': BarChart3, bell: Bell, 'bell-off': BellOff, bold: Bold, bookmark: BookmarkCheck, calendar: Calendar, camera: Camera,
  check: Check, 'check-check': CheckCheck, down: ChevronDown, left: ChevronLeft, right: ChevronRight, circle: Circle, dashed: CircleDashed, clock: Clock, copy: Copy, download: Download,
  eye: Eye, 'eye-off': EyeOff, file: File, doc: FileText, forward: Forward, globe: Globe, hash: Hash, headphones: Headphones, help: HelpCircle, image: Image, info: Info, translate: Languages, link: Link2,
  lock: Lock, logout: LogOut, 'map-pin': MapPin, megaphone: Megaphone, chat: MessageSquare, 'chat-plus': MessageSquarePlus, mic: Mic, 'mic-off': MicOff, monitor: Monitor, 'screen-share': MonitorUp,
  more: MoreVertical, paint: Paintbrush, palette: Palette, attach: Paperclip, pause: Pause, edit: Pencil, phone: Phone, 'phone-call': PhoneCall, 'phone-in': PhoneIncoming, 'phone-missed': PhoneMissed,
  'phone-off': PhoneOff, 'phone-out': PhoneOutgoing, pin: Pin, unpin: PinOff, play: Play, plus: Plus, qr: QrCode, reply: Reply, search: Search, send: Send, settings: Settings, share: Share2,
  shield: Shield, 'shield-check': ShieldCheck, sliders: SlidersHorizontal, 'phone-device': Smartphone, smile: Smile, star: Star, note: StickyNote, sun: Sun, moon: Moon, trash: Trash2, undo: Undo2,
  user: User, 'user-plus': UserPlus, users: Users, video: Video, 'video-off': VideoOff, volume: Volume2, x: X, tablet: Tablet, laptop: Laptop, folder: Folder, filter: Filter, refresh: RefreshCw,
  key: KeyRound, flag: Flag, edit3: Edit3, radio: Radio, 'switch-camera': SwitchCamera, tasks: ListChecks, cloud: Cloud, disk: HardDrive, database: Database, sparkles: Sparkles, wifi: Wifi,
  'wifi-off': WifiOff, mail: Mail, gauge: Gauge, home: Home, 'flash': Zap, 'flash-off': ZapOff, wand: Wand2, stop: Square, 'arrow-in': ArrowDownLeft, 'arrow-out': ArrowUpRight, keypad: Grip, heart: Heart, 'cal-grid': CalendarDays, 'image-plus': ImagePlus, pen: PenLine, updates: Disc3, 'cal-clock': CalendarClock, keyboard: Keyboard, backspace: Delete, sticker: Sticker, crop: Crop, music: Music, 'menu-lines': AlignCenter,
} as const;
/** Tab-bar icons drawn for HuZiT: outlined when idle, solid when selected. */
function NavIcon({ name, size, fill }: { name: 'nav-chats' | 'nav-updates' | 'nav-communities' | 'nav-calls'; size: number; fill?: boolean }) {
  const f = fill ? 'currentColor' : 'none'; const cut = fill ? 'var(--nav-pill, #D8FDD2)' : 'currentColor';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {name === 'nav-chats' ? <><path d="M2.5 5h17A1.5 1.5 0 0 1 21 6.500v11a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 5 17.500V9z" fill={f} /><path d="M9 10.200h8M9 14h5.500" stroke={cut} /></>
        : name === 'nav-updates' ? <><circle cx="12" cy="12" r="4.600" fill={f} /><path d="M9.200 3.300a9.200 9.200 0 0 1 5.600 0M18.300 5.300a9.200 9.200 0 0 1 2.800 4.800M21 14.200a9.200 9.200 0 0 1-3 4.700M14.400 20.900a9.200 9.200 0 0 1-5.400-.2M3.400 15.200 2.700 20.800l3.900-1.300M2.900 11a9.200 9.200 0 0 1 2.900-5.800" /></>
          : name === 'nav-communities' ? <><circle cx="12" cy="8" r="3" fill={f} /><circle cx="5" cy="9.800" r="1.900" fill={f} /><circle cx="19" cy="9.800" r="1.900" fill={f} /><path d="M6.800 18.500v-1c0-2.300 2.200-3.700 5.200-3.700s5.200 1.400 5.200 3.700v1z" fill={f} /><path d="M4.200 18.500H1.500v-1c0-1.500 1-2.600 2.700-2.900M19.800 18.500h2.700v-1c0-1.500-1-2.600-2.700-2.900" /></>
            : <path d="M6.400 3H4.500A1.500 1.500 0 0 0 3 4.600C3.400 13.700 10.300 20.600 19.400 21a1.500 1.500 0 0 0 1.600-1.500v-3.300a1 1 0 0 0-.8-1l-3.700-.8a1 1 0 0 0-1 .3l-1.800 1.900a14 14 0 0 1-6.300-6.300l1.900-1.800a1 1 0 0 0 .3-1L8.800 3.800a1 1 0 0 0-1-.8z" fill={f} />}
    </svg>
  );
}

const NAV = ['nav-chats', 'nav-updates', 'nav-communities', 'nav-calls'] as const;
export type IconName = keyof typeof MAP | (typeof NAV)[number];

export function Icon({ name, size = 22, stroke = 1.9, className, style, fill }: { name: IconName; size?: number; stroke?: number; className?: string; style?: CSSProperties; fill?: boolean }) {
  if ((NAV as readonly string[]).includes(name)) return <NavIcon name={name as (typeof NAV)[number]} size={size} fill={fill} />;
  const C = MAP[name as keyof typeof MAP];
  return <C size={size} strokeWidth={stroke} className={className} style={style} aria-hidden="true" fill={fill ? 'currentColor' : 'none'} />;
}
