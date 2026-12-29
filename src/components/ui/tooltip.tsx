import React, { useState, useRef, useEffect, useId, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";


type TooltipSide = "top" | "right" | "bottom" | "left"
type TooltipAlign = "start" | "center" | "end"

interface TooltipProps {
  /** 触发元素 */
  children: React.ReactNode
  /** 提示文本内容 */
  content: React.ReactNode
  /** 显示延迟（毫秒） */
  delay?: number
  /** 提示框位置 */
  side?: TooltipSide
  /** 提示框对齐方式 */
  align?: TooltipAlign
  /** 是否禁用 */
  disabled?: boolean
  /** 额外的 CSS 类名 */
  className?: string
  /** 触发元素的额外 CSS 类名 */
  triggerClassName?: string
}

/**
 * Tooltip - 优化的提示框组件
 */
export function Tooltip({
  children,
  content,
  delay = 300,
  side = "top",
  align = "center",
  disabled = false,
  className,
  triggerClassName,
}: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false)
  const tooltipId = useId()
  const timerRef = useRef<number | null>(null)
  const triggerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const [effectiveSide, setEffectiveSide] = useState<TooltipSide>(side)

  // 计算提示框位置
  useLayoutEffect(() => {
    if (!isVisible || disabled) return
    const updatePosition = () => {
      if (!triggerRef.current || !tooltipRef.current) return
      const rect = triggerRef.current.getBoundingClientRect()
      const offset = 8 // 提示框与触发元素的距离

      let currentSide = side

      // 如果指定了顶部显示，检查空间是否足够
      if (side === "top") {
        // 尝试获取提示框的大致高度（如果还没渲染，预估一个值，或者等下一次渲染调整）
        const estimatedHeight = tooltipRef.current?.offsetHeight || 200
        if (rect.top - estimatedHeight - offset < 0) {
          currentSide = "bottom"
        }
      }
      setEffectiveSide(currentSide)

      let top = 0
      let left = 0

      // 计算基础位置
      switch (currentSide) {
        case "top":
          top = rect.top - offset
          break
        case "bottom":
          top = rect.bottom + offset
          break
        case "left":
          top = rect.top + rect.height / 2
          left = rect.left - offset
          break
        case "right":
          top = rect.top + rect.height / 2
          left = rect.right + offset
          break
      }

      // 计算对齐方式
      if (currentSide === "top" || currentSide === "bottom") {
        const width = tooltipRef.current.offsetWidth
        const preferred = align === "start" ? rect.left
          : align === "end" ? rect.right - width
          : rect.left + (rect.width - width) / 2
        left = Math.max(12, Math.min(preferred, window.innerWidth - width - 12))
      } else {
        switch (align) {
          case "start":
            top = rect.top
            break
          case "center":
            top = rect.top + rect.height / 2
            break
          case "end":
            top = rect.bottom
            break
        }
      }

      setPosition({ top, left })
    }
    updatePosition()
    window.addEventListener("resize", updatePosition)
    return () => window.removeEventListener("resize", updatePosition)
  }, [isVisible, disabled, side, align, content])

  const show = () => {
    if (disabled || isVisible || timerRef.current !== null) return

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setIsVisible(true)
    }, delay)
  }

  const hide = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setIsVisible(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      hide()
    }
  }

  // 禁用或卸载后，不再响应之前的延迟显示。
  useEffect(() => {
    if (disabled) setIsVisible(false)
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [disabled])

  // 计算 transform 原点
  const getTransformOrigin = () => {
    switch (effectiveSide) {
      case "top":
        return "bottom center"
      case "bottom":
        return "top center"
      case "left":
        return "right center"
      case "right":
        return "left center"
    }
  }

  // 计算 transform 位移
  const getTransform = () => {
    switch (effectiveSide) {
      case "top":
        return "translate(0%, -100%)"
      case "bottom":
        return "translate(0%, 0%)"
      case "left":
        return "translate(-100%, -50%)"
      case "right":
        return "translate(0%, -50%)"
    }
  }

  const tooltipElement = isVisible && !disabled ? (
    <div
      ref={tooltipRef}
      className={cn(
        "fixed z-[9999] px-2 py-1 text-xs font-medium w-max max-w-[calc(100vw-24px)] whitespace-normal wrap-anywhere",
        "bg-popover text-popover-foreground",
        "rounded-md shadow-md border border-border",
        "animate-in fade-in-0 zoom-in-95 duration-200",
        "pointer-events-none",
        className
      )}
      style={{
        top: `${position.top}px`,
        left: `${position.left}px`,
        transform: getTransform(),
        transformOrigin: getTransformOrigin(),
      }}
      id={tooltipId}
      role="tooltip"
      onKeyDown={handleKeyDown}
    >
      {content}
    </div>
  ) : null

  return (
    <div
      className={cn("inline-flex items-center", triggerClassName)}
      ref={triggerRef}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-describedby={tooltipElement ? tooltipId : undefined}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={0}
    >
      {children}
      {typeof document !== "undefined" && createPortal(tooltipElement, document.body)}
    </div>
  )
}
