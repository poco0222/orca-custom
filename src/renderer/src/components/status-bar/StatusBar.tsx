import React from 'react'
import { ThemeStudio } from '../theme-studio/ThemeStudio'
import { StatusBarSurface, type StatusBarProps } from './StatusBarSurface'

export const StatusBar = React.memo(function StatusBar(props: StatusBarProps): React.JSX.Element {
  return (
    <>
      <StatusBarSurface {...props} />
      <ThemeStudio />
    </>
  )
})
