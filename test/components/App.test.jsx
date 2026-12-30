import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from '../../src/App.jsx'

describe('website checks', () => {
  it('does not render controls that can submit a target', () => {
    render(<App />)

    expect(screen.getByRole('heading', { name: 'Check a website before you choose.' }))
      .toBeInTheDocument()
    expect(screen.getByText('Website checks are currently unavailable.'))
      .toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
