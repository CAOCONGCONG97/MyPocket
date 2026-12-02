declare module 'relationship.js' {
  type RelationshipOptions = {
    text?: string
    target?: string
    sex?: number
    type?: string
    reverse?: boolean
    mode?: string
    optimal?: boolean
  }

  function relationship(input: RelationshipOptions | string): string[]
  export default relationship
}
