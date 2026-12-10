/** MoLink brand mark (OEM). Source: new-api web/public/logo.png. */
import { cn } from '@/lib/utils'
import logo from './molink-logo.png'

export function MolinkMark({ className }: { className?: string }) {
  return <img src={logo} alt="MoLink" draggable={false} className={cn('select-none rounded-[22%]', className)} />
}
