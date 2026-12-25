import {
  Target, Heart, Briefcase, GraduationCap, Dumbbell, Wallet,
  PiggyBank, BookOpen, Rocket, Plane, Home, Users, Brain, Zap,
  TrendingUp, Award, Star, Flag, Compass, Coffee, Sun, Moon,
  Calendar, Clock, Map, MapPin, Trophy, Sprout, Leaf, Flame,
  Mountain, Ship, Car, Bike, Music, Camera, Code, Palette,
  PenTool, Mic, Gift, Globe, Shield, Anchor, Feather, Bell,
  AlertTriangle, BarChart3, CheckCircle2, ChefHat, ClipboardList, Columns3, FileText, Fish, Grid2x2, HelpCircle,
  Activity, Languages, Layout, LayoutGrid, Lightbulb, ListChecks, MessageCircle, Palmtree, PartyPopper, RefreshCw,
  RotateCw, Search, Sigma, Sparkles, Workflow, Youtube,
} from 'lucide-react';

// Every icon a system template names (server/pb_migrations/data/system_templates.json) and the one of a saved template
// (SaveTemplateDialog) must be here: an unknown name draws the target, so most of the gallery looked alike
// (code analysis 6, F1-11; tests/dynamic-icon.js compares the two lists).
const iconMap = {
  Target, Heart, Briefcase, GraduationCap, Dumbbell, Wallet,
  PiggyBank, BookOpen, Rocket, Plane, Home, Users, Brain, Zap,
  TrendingUp, Award, Star, Flag, Compass, Coffee, Sun, Moon,
  Calendar, Clock, Map, MapPin, Trophy, Sprout, Leaf, Flame,
  Mountain, Ship, Car, Bike, Music, Camera, Code, Palette,
  PenTool, Mic, Gift, Globe, Shield, Anchor, Feather, Bell,
  AlertTriangle, BarChart3, CheckCircle2, ChefHat, ClipboardList, Columns3, FileText, Fish, Grid2x2, HelpCircle,
  Activity, Languages, Layout, LayoutGrid, Lightbulb, ListChecks, MessageCircle, Palmtree, PartyPopper, RefreshCw,
  RotateCw, Search, Sigma, Sparkles, Workflow, Youtube,
};

export default function DynamicIcon({ name, ...props }) {
  // vlastní klíč, ne prototyp — name z dat mapy může být „constructor" apod.
  const IconComponent = (Object.prototype.hasOwnProperty.call(iconMap, name) && iconMap[name]) || Target;
  return <IconComponent {...props} />;
}