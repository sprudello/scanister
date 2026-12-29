import { render, screen } from '@testing-library/react'
import App from './App'

describe('App', () => {
  it('renders the heading and tagline', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    expect(screen.getByText('Drink can collection for friends.')).toBeInTheDocument()
  })
})
