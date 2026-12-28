import { useState } from 'react'
import { Check, Copy, ScrollText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { writeClipboardText } from '@/lib/clipboard/clipboard'

export function ExecutionLogPopover({
  label,
  address,
  error,
}: {
  label: string
  address: string
  error: string
}) {
  const [copied, setCopied] = useState(false)

  function copyError() {
    void writeClipboardText(error).then(
      () => {
        setCopied(true)
        toast.success('Error copied')
      },
      () => toast.error('Could not copy the error')
    )
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          aria-label={`Show execution log for ${address}`}
        >
          <ScrollText />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        aria-label={`Execution log for ${address}`}
        className="w-[min(26rem,calc(100vw-2rem))]"
      >
        <PopoverHeader>
          <PopoverTitle className="text-[13px] font-semibold">
            Execution log
          </PopoverTitle>
          <PopoverDescription className="text-xs">
            {label}
            <span className="block truncate font-mono text-xs" title={address}>
              {address}
            </span>
          </PopoverDescription>
        </PopoverHeader>
        <div className="bg-muted/50 max-h-72 overflow-y-auto overscroll-contain rounded-md p-2.5">
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
            {error}
          </p>
        </div>
        <div className="flex justify-end border-t pt-2.5">
          <Button variant="outline" size="xs" onClick={copyError}>
            {copied ? (
              <Check data-icon="inline-start" />
            ) : (
              <Copy data-icon="inline-start" />
            )}
            {copied ? 'Copied' : 'Copy error'}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
